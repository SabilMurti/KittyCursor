#[path = "../uiaccess-helper/src/protocol.rs"]
pub mod protocol;

#[cfg(windows)]
mod imp {
    use super::protocol::{
        self, ShmHeader, SlotMeta, EVENT_NAME, HEADER_SIZE, SHM_MAGIC, SHM_NAME, SHM_TOTAL_BYTES,
        SHM_VERSION, SLOT_COUNT, SLOT_META_SIZE,
    };
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{fence, Ordering};
    use std::sync::Mutex;

    type Handle = *mut c_void;
    const INVALID_HANDLE_VALUE: Handle = (-1isize) as Handle;
    const PAGE_READWRITE: u32 = 0x04;
    const FILE_MAP_ALL_ACCESS: u32 = 0x000F_001F;
    const TOKEN_QUERY: u32 = 0x0008;
    const TOKEN_USER: i32 = 1;
    const SDDL_REVISION_1: u32 = 1;
    const WAIT_TIMEOUT: u32 = 0x0000_0102;
    const SEE_MASK_NOCLOSEPROCESS: u32 = 0x0000_0040;
    const SW_HIDE: i32 = 0;

    #[repr(C)]
    struct SecurityAttributes {
        n_length: u32,
        lp_security_descriptor: *mut c_void,
        b_inherit_handle: i32,
    }

    #[repr(C)]
    struct SidAndAttributes {
        sid: *mut c_void,
        attributes: u32,
    }

    #[repr(C)]
    struct TokenUserInfo {
        user: SidAndAttributes,
    }

    #[repr(C)]
    struct ShellExecuteInfoW {
        cb_size: u32,
        f_mask: u32,
        hwnd: *mut c_void,
        lp_verb: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show: i32,
        h_inst_app: *mut c_void,
        lp_id_list: *mut c_void,
        lp_class: *const u16,
        hkey_class: *mut c_void,
        dw_hot_key: u32,
        h_icon_or_monitor: *mut c_void,
        h_process: Handle,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> Handle;
        fn GetCurrentProcessId() -> u32;
        fn CreateFileMappingW(
            h_file: Handle,
            lp_sa: *const SecurityAttributes,
            fl_protect: u32,
            max_hi: u32,
            max_lo: u32,
            lp_name: *const u16,
        ) -> Handle;
        fn MapViewOfFile(h_map: Handle, access: u32, off_hi: u32, off_lo: u32, bytes: usize) -> *mut u8;
        fn UnmapViewOfFile(base: *const c_void) -> i32;
        fn CreateEventW(lp_sa: *const SecurityAttributes, manual_reset: i32, initial: i32, name: *const u16) -> Handle;
        fn SetEvent(h_event: Handle) -> i32;
        fn WaitForSingleObject(h: Handle, ms: u32) -> u32;
        fn CloseHandle(h: Handle) -> i32;
        fn LocalFree(ptr: *mut c_void) -> *mut c_void;
    }

    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(proc_h: Handle, access: u32, token_h: *mut Handle) -> i32;
        fn GetTokenInformation(
            token_h: Handle,
            class: i32,
            info: *mut c_void,
            len: u32,
            ret_len: *mut u32,
        ) -> i32;
        fn ConvertSidToStringSidW(sid: *mut c_void, str_sid: *mut *mut u16) -> i32;
        fn ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl: *const u16,
            rev: u32,
            out_sd: *mut *mut c_void,
            out_len: *mut u32,
        ) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteExW(info: *mut ShellExecuteInfoW) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    unsafe fn current_user_sid_string() -> Option<String> {
        let mut token: Handle = null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 || token.is_null() {
            return None;
        }
        let mut needed: u32 = 0;
        GetTokenInformation(token, TOKEN_USER, null_mut(), 0, &mut needed);
        if needed == 0 {
            CloseHandle(token);
            return None;
        }
        let mut buf = vec![0u8; needed as usize];
        let ok = GetTokenInformation(token, TOKEN_USER, buf.as_mut_ptr().cast(), needed, &mut needed);
        CloseHandle(token);
        if ok == 0 {
            return None;
        }
        let tu = &*(buf.as_ptr() as *const TokenUserInfo);
        let mut wide_ptr: *mut u16 = null_mut();
        if ConvertSidToStringSidW(tu.user.sid, &mut wide_ptr) == 0 || wide_ptr.is_null() {
            return None;
        }
        let mut len = 0usize;
        while *wide_ptr.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(wide_ptr, len);
        let s = String::from_utf16_lossy(slice);
        LocalFree(wide_ptr.cast());
        Some(s)
    }

    /// Creates a strict security descriptor granting access ONLY to current user SID, SYSTEM, and Admins.
    unsafe fn create_user_only_sd() -> *mut c_void {
        let Some(sid) = current_user_sid_string() else {
            return null_mut();
        };
        let sddl = format!("D:P(A;;GA;;;{sid})(A;;GA;;;SY)(A;;GA;;;BA)");
        let wide = to_wide(&sddl);
        let mut sd: *mut c_void = null_mut();
        let ok = ConvertStringSecurityDescriptorToSecurityDescriptorW(
            wide.as_ptr(),
            SDDL_REVISION_1,
            &mut sd,
            null_mut(),
        );
        if ok == 0 { null_mut() } else { sd }
    }

    struct BridgeState {
        h_map: Handle,
        base: *mut u8,
        h_event: Handle,
        h_helper: Handle,
        slot_seq: [u64; SLOT_COUNT],
        frame_seq: u64,
    }

    unsafe impl Send for BridgeState {}

    impl BridgeState {
        fn destroy(&mut self) {
            unsafe {
                if !self.base.is_null() {
                    let hdr = self.base as *mut ShmHeader;
                    std::ptr::write_volatile(&mut (*hdr).shutdown, 1);
                    if !self.h_event.is_null() {
                        SetEvent(self.h_event);
                    }
                    UnmapViewOfFile(self.base.cast());
                    self.base = null_mut();
                }
                if !self.h_helper.is_null() {
                    CloseHandle(self.h_helper);
                    self.h_helper = null_mut();
                }
                if !self.h_event.is_null() {
                    CloseHandle(self.h_event);
                    self.h_event = null_mut();
                }
                if !self.h_map.is_null() {
                    CloseHandle(self.h_map);
                    self.h_map = null_mut();
                }
            }
        }
    }

    impl Drop for BridgeState {
        fn drop(&mut self) {
            self.destroy();
        }
    }

    static BRIDGE: Mutex<Option<BridgeState>> = Mutex::new(None);

    pub fn ensure_shm() -> Result<(), String> {
        let mut guard = BRIDGE.lock().map_err(|_| "Bridge lock poisoned".to_string())?;
        if guard.is_some() {
            return Ok(());
        }
        unsafe {
            let sd = create_user_only_sd();
            if sd.is_null() {
                return Err("Failed creating strict shared-memory security descriptor".to_string());
            }
            let sa = SecurityAttributes {
                n_length: std::mem::size_of::<SecurityAttributes>() as u32,
                lp_security_descriptor: sd,
                b_inherit_handle: 0,
            };
            let shm_name = to_wide(SHM_NAME);
            let evt_name = to_wide(EVENT_NAME);
            let h_map = CreateFileMappingW(
                INVALID_HANDLE_VALUE,
                &sa,
                PAGE_READWRITE,
                0,
                SHM_TOTAL_BYTES as u32,
                shm_name.as_ptr(),
            );
            let h_event = CreateEventW(&sa, 0, 0, evt_name.as_ptr());
            LocalFree(sd);

            if h_map.is_null() || h_event.is_null() {
                if !h_event.is_null() { CloseHandle(h_event); }
                if !h_map.is_null() { CloseHandle(h_map); }
                return Err("Failed creating shared memory or frame event".to_string());
            }

            let base = MapViewOfFile(h_map, FILE_MAP_ALL_ACCESS, 0, 0, SHM_TOTAL_BYTES);
            if base.is_null() {
                CloseHandle(h_event);
                CloseHandle(h_map);
                return Err("MapViewOfFile failed in host".to_string());
            }

            std::ptr::write_bytes(base, 0, SHM_TOTAL_BYTES);
            let hdr = base as *mut ShmHeader;
            (*hdr).magic = SHM_MAGIC;
            (*hdr).version = SHM_VERSION;
            (*hdr).parent_pid = GetCurrentProcessId();
            (*hdr).shutdown = 0;
            (*hdr).frame_seq = 0;
            (*hdr).slot_count = SLOT_COUNT as u32;

            for i in 0..SLOT_COUNT {
                let meta = base.add(HEADER_SIZE + i * SLOT_META_SIZE) as *mut SlotMeta;
                (*meta).seq = 0;
                (*meta).visible = 0;
                (*meta).data_offset = protocol::slot_data_offset(i) as u32;
            }
            fence(Ordering::Release);

            *guard = Some(BridgeState {
                h_map,
                base,
                h_event,
                h_helper: null_mut(),
                slot_seq: [0; SLOT_COUNT],
                frame_seq: 0,
            });
        }
        Ok(())
    }

    pub fn is_helper_alive() -> bool {
        let Ok(mut guard) = BRIDGE.lock() else { return false };
        let Some(st) = guard.as_mut() else { return false };
        if st.h_helper.is_null() {
            return false;
        }
        unsafe {
            if WaitForSingleObject(st.h_helper, 0) == WAIT_TIMEOUT {
                true
            } else {
                CloseHandle(st.h_helper);
                st.h_helper = null_mut();
                false
            }
        }
    }

    pub fn launch_helper(helper_exe: &Path) -> Result<(), String> {
        if !helper_exe.is_file() {
            return Err("UIAccess helper is not installed".to_string());
        }
        ensure_shm()?;

        // Reset shutdown flag & stop prior helper handle if still alive.
        {
            let mut guard = BRIDGE.lock().map_err(|_| "Bridge lock poisoned".to_string())?;
            let st = guard.as_mut().ok_or_else(|| "Bridge unavailable".to_string())?;
            unsafe {
                if !st.h_helper.is_null() {
                    if WaitForSingleObject(st.h_helper, 0) == WAIT_TIMEOUT {
                        return Ok(());
                    }
                    CloseHandle(st.h_helper);
                    st.h_helper = null_mut();
                }
                let hdr = st.base as *mut ShmHeader;
                std::ptr::write_volatile(&mut (*hdr).shutdown, 0);
            }
        }

        let verb = to_wide("open");
        let file = to_wide(&helper_exe.to_string_lossy());
        let dir = helper_exe.parent().map(|p| to_wide(&p.to_string_lossy()));
        let mut sei = ShellExecuteInfoW {
            cb_size: std::mem::size_of::<ShellExecuteInfoW>() as u32,
            f_mask: SEE_MASK_NOCLOSEPROCESS,
            hwnd: null_mut(),
            lp_verb: verb.as_ptr(),
            lp_file: file.as_ptr(),
            lp_parameters: null(),
            lp_directory: dir.as_ref().map(|d| d.as_ptr()).unwrap_or(null()),
            n_show: SW_HIDE,
            h_inst_app: null_mut(),
            lp_id_list: null_mut(),
            lp_class: null(),
            hkey_class: null_mut(),
            dw_hot_key: 0,
            h_icon_or_monitor: null_mut(),
            h_process: null_mut(),
        };
        let ok = unsafe { ShellExecuteExW(&mut sei) };
        if ok == 0 || sei.h_process.is_null() {
            return Err("Failed launching kitty-overlay-uiaccess.exe".to_string());
        }

        if let Ok(mut guard) = BRIDGE.lock() {
            if let Some(st) = guard.as_mut() {
                st.h_helper = sei.h_process;
            } else {
                unsafe { CloseHandle(sei.h_process); }
            }
        }
        Ok(())
    }

    pub fn write_slot(
        slot: usize,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        visible: bool,
        flip_y: bool,
        rgba: &[u8],
    ) -> Result<(), String> {
        if slot >= SLOT_COUNT {
            return Err("Invalid overlay slot".to_string());
        }
        if visible {
            if !protocol::validate_slot_dims(slot, w, h) {
                return Err("Invalid frame dimensions".to_string());
            }
            let expected = (w as usize) * (h as usize) * 4;
            if rgba.len() < expected {
                return Err("Frame buffer smaller than declared dimensions".to_string());
            }
        }

        let mut guard = BRIDGE.lock().map_err(|_| "Bridge lock poisoned".to_string())?;
        let Some(st) = guard.as_mut() else { return Ok(()) };
        if st.base.is_null() {
            return Ok(());
        }

        unsafe {
            let meta = st.base.add(HEADER_SIZE + slot * SLOT_META_SIZE) as *mut SlotMeta;
            let odd_seq = st.slot_seq[slot].wrapping_add(1) | 1;
            std::ptr::write_volatile(&mut (*meta).seq, odd_seq);
            fence(Ordering::Release);

            if visible {
                let off = protocol::slot_data_offset(slot);
                let dst = std::slice::from_raw_parts_mut(st.base.add(off), (w as usize) * (h as usize) * 4);
                protocol::convert_rgba_to_bgra(rgba, dst, w, h, flip_y);
                std::ptr::write_volatile(&mut (*meta).x, x);
                std::ptr::write_volatile(&mut (*meta).y, y);
                std::ptr::write_volatile(&mut (*meta).w, w);
                std::ptr::write_volatile(&mut (*meta).h, h);
                std::ptr::write_volatile(&mut (*meta).visible, 1);
                std::ptr::write_volatile(&mut (*meta).data_offset, off as u32);
            } else {
                std::ptr::write_volatile(&mut (*meta).visible, 0);
            }

            fence(Ordering::Release);
            let even_seq = odd_seq.wrapping_add(1);
            st.slot_seq[slot] = even_seq;
            std::ptr::write_volatile(&mut (*meta).seq, even_seq);

            st.frame_seq = st.frame_seq.wrapping_add(1);
            let hdr = st.base as *mut ShmHeader;
            std::ptr::write_volatile(&mut (*hdr).frame_seq, st.frame_seq);
            SetEvent(st.h_event);
        }
        Ok(())
    }

    pub fn hide_all() {
        for slot in 0..SLOT_COUNT {
            let _ = write_slot(slot, 0, 0, 0, 0, false, false, &[]);
        }
    }

    pub fn shutdown() {
        if let Ok(mut guard) = BRIDGE.lock() {
            if let Some(mut st) = guard.take() {
                st.destroy();
            }
        }
    }
}

#[cfg(windows)]
pub use imp::{hide_all, is_helper_alive, launch_helper, shutdown, write_slot};

#[cfg(not(windows))]
pub fn is_helper_alive() -> bool { false }
#[cfg(not(windows))]
pub fn launch_helper(_helper_exe: &std::path::Path) -> Result<(), String> {
    Err("UIAccess helper is only supported on Windows.".to_string())
}
#[cfg(not(windows))]
pub fn write_slot(_s: usize, _x: i32, _y: i32, _w: u32, _h: u32, _v: bool, _f: bool, _rgba: &[u8]) -> Result<(), String> {
    Ok(())
}
#[cfg(not(windows))]
pub fn hide_all() {}
#[cfg(not(windows))]
pub fn shutdown() {}
