#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod protocol;

#[cfg(windows)]
mod win {
    use crate::protocol::{
        self, ShmHeader, SlotMeta, EVENT_NAME, HEADER_SIZE, SHM_MAGIC, SHM_NAME, SHM_TOTAL_BYTES,
        SHM_VERSION, SLOT_COUNT, SLOT_MAX_DIMS, SLOT_META_SIZE,
    };
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr::{null, null_mut};
    use std::sync::atomic::{fence, Ordering};

    type Handle = *mut c_void;
    type Hwnd = *mut c_void;
    type Hdc = *mut c_void;
    type Hbitmap = *mut c_void;
    type Hgdiobj = *mut c_void;
    type Hinstance = *mut c_void;

    const FILE_MAP_READ: u32 = 0x0004;
    const SYNCHRONIZE: u32 = 0x0010_0000;
    const WAIT_OBJECT_0: u32 = 0;
    const QS_ALLINPUT: u32 = 0x04FF;
    const PM_REMOVE: u32 = 0x0001;

    const WS_POPUP: u32 = 0x8000_0000;
    const WS_EX_TOPMOST: u32 = 0x0000_0008;
    const WS_EX_TRANSPARENT: u32 = 0x0000_0020;
    const WS_EX_TOOLWINDOW: u32 = 0x0000_0080;
    const WS_EX_LAYERED: u32 = 0x0008_0000;
    const WS_EX_NOACTIVATE: u32 = 0x0800_0000;

    const SW_HIDE: i32 = 0;
    const SW_SHOWNA: i32 = 8;
    const HWND_TOPMOST: Hwnd = (-1isize) as Hwnd;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_SHOWWINDOW: u32 = 0x0040;

    const BI_RGB: u32 = 0;
    const DIB_RGB_COLORS: u32 = 0;
    const AC_SRC_OVER: u8 = 0x00;
    const AC_SRC_ALPHA: u8 = 0x01;
    const ULW_ALPHA: u32 = 0x0000_0002;
    const WM_QUIT: u32 = 0x0012;
    const DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2: isize = -4;

    const SM_XVIRTUALSCREEN: i32 = 76;
    const SM_YVIRTUALSCREEN: i32 = 77;
    const SM_CXVIRTUALSCREEN: i32 = 78;
    const SM_CYVIRTUALSCREEN: i32 = 79;

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Size {
        cx: i32,
        cy: i32,
    }

    #[repr(C)]
    struct BlendFunction {
        blend_op: u8,
        blend_flags: u8,
        source_constant_alpha: u8,
        alpha_format: u8,
    }

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    struct BitmapInfo {
        bmi_header: BitmapInfoHeader,
        bmi_colors: [u32; 1],
    }

    #[repr(C)]
    struct WndClassExW {
        cb_size: u32,
        style: u32,
        lpfn_wnd_proc: extern "system" fn(Hwnd, u32, usize, isize) -> isize,
        cb_cls_extra: i32,
        cb_wnd_extra: i32,
        h_instance: Hinstance,
        h_icon: Handle,
        h_cursor: Handle,
        hbr_background: Handle,
        lpsz_menu_name: *const u16,
        lpsz_class_name: *const u16,
        h_icon_sm: Handle,
    }

    #[repr(C)]
    struct Msg {
        hwnd: Hwnd,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
        l_private: u32,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> Hinstance;
        fn OpenFileMappingW(dw_desired_access: u32, b_inherit_handle: i32, lp_name: *const u16) -> Handle;
        fn MapViewOfFile(h_file_mapping: Handle, dw_desired_access: u32, off_hi: u32, off_lo: u32, bytes: usize) -> *mut u8;
        fn UnmapViewOfFile(base: *const c_void) -> i32;
        fn OpenEventW(dw_desired_access: u32, b_inherit_handle: i32, lp_name: *const u16) -> Handle;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> Handle;
        fn WaitForSingleObject(h_handle: Handle, dw_milliseconds: u32) -> u32;
        fn CloseHandle(h_object: Handle) -> i32;
        fn Sleep(ms: u32);
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassExW(lpwcx: *const WndClassExW) -> u16;
        fn CreateWindowExW(
            ex_style: u32,
            class_name: *const u16,
            window_name: *const u16,
            style: u32,
            x: i32,
            y: i32,
            width: i32,
            height: i32,
            parent: Hwnd,
            menu: Handle,
            instance: Hinstance,
            param: *mut c_void,
        ) -> Hwnd;
        fn DestroyWindow(hwnd: Hwnd) -> i32;
        fn DefWindowProcW(hwnd: Hwnd, msg: u32, wp: usize, lp: isize) -> isize;
        fn ShowWindow(hwnd: Hwnd, cmd: i32) -> i32;
        fn SetWindowPos(hwnd: Hwnd, after: Hwnd, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
        fn UpdateLayeredWindow(
            hwnd: Hwnd,
            hdc_dst: Hdc,
            ppt_dst: *const Point,
            psize: *const Size,
            hdc_src: Hdc,
            ppt_src: *const Point,
            cr_key: u32,
            pblend: *const BlendFunction,
            dw_flags: u32,
        ) -> i32;
        fn GetDC(hwnd: Hwnd) -> Hdc;
        fn ReleaseDC(hwnd: Hwnd, hdc: Hdc) -> i32;
        fn PeekMessageW(lp_msg: *mut Msg, hwnd: Hwnd, min: u32, max: u32, remove: u32) -> i32;
        fn TranslateMessage(lp_msg: *const Msg) -> i32;
        fn DispatchMessageW(lp_msg: *const Msg) -> isize;
        fn MsgWaitForMultipleObjects(count: u32, handles: *const Handle, wait_all: i32, ms: u32, wake_mask: u32) -> u32;
        fn SetProcessDpiAwarenessContext(value: isize) -> i32;
        fn GetSystemMetrics(index: i32) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(hdc: Hdc) -> Hdc;
        fn DeleteDC(hdc: Hdc) -> i32;
        fn CreateDIBSection(
            hdc: Hdc,
            pbmi: *const BitmapInfo,
            usage: u32,
            ppv_bits: *mut *mut u8,
            h_section: Handle,
            offset: u32,
        ) -> Hbitmap;
        fn SelectObject(hdc: Hdc, h: Hgdiobj) -> Hgdiobj;
        fn DeleteObject(h: Hgdiobj) -> i32;
    }

    extern "system" fn wnd_proc(hwnd: Hwnd, msg: u32, wp: usize, lp: isize) -> isize {
        unsafe { DefWindowProcW(hwnd, msg, wp, lp) }
    }

    fn to_wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    fn log_err(msg: &str) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let dir = std::path::PathBuf::from(appdata).join("KittyCursor");
            let _ = std::fs::create_dir_all(&dir);
            let _ = std::fs::write(dir.join("helper-error.log"), format!("{msg}\n"));
        }
    }

    struct SlotWindow {
        hwnd: Hwnd,
        hdc_mem: Hdc,
        hbmp: Hbitmap,
        old_obj: Hgdiobj,
        bits: *mut u8,
        max_w: u32,
        last_seq: u64,
        visible: bool,
    }

    impl SlotWindow {
        unsafe fn new(class_w: &[u16], hinst: Hinstance, hdc_screen: Hdc, max_w: u32, max_h: u32) -> Result<Self, &'static str> {
            let title = to_wide("KittyCursor UIAccess Layer");
            let hwnd = CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
                class_w.as_ptr(),
                title.as_ptr(),
                WS_POPUP,
                0,
                0,
                1,
                1,
                null_mut(),
                null_mut(),
                hinst,
                null_mut(),
            );
            if hwnd.is_null() {
                return Err("CreateWindowExW failed");
            }

            let hdc_mem = CreateCompatibleDC(hdc_screen);
            if hdc_mem.is_null() {
                DestroyWindow(hwnd);
                return Err("CreateCompatibleDC failed");
            }

            // Negative bi_height = top-down DIB matching GDI UpdateLayeredWindow row order.
            let bmi = BitmapInfo {
                bmi_header: BitmapInfoHeader {
                    bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                    bi_width: max_w as i32,
                    bi_height: -(max_h as i32),
                    bi_planes: 1,
                    bi_bit_count: 32,
                    bi_compression: BI_RGB,
                    bi_size_image: max_w * max_h * 4,
                    bi_x_pels_per_meter: 0,
                    bi_y_pels_per_meter: 0,
                    bi_clr_used: 0,
                    bi_clr_important: 0,
                },
                bmi_colors: [0],
            };
            let mut bits: *mut u8 = null_mut();
            let hbmp = CreateDIBSection(hdc_mem, &bmi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
            if hbmp.is_null() || bits.is_null() {
                DeleteDC(hdc_mem);
                DestroyWindow(hwnd);
                return Err("CreateDIBSection failed");
            }
            let old_obj = SelectObject(hdc_mem, hbmp);
            Ok(Self {
                hwnd,
                hdc_mem,
                hbmp,
                old_obj,
                bits,
                max_w,
                last_seq: 0,
                visible: false,
            })
        }

        unsafe fn hide(&mut self) {
            if self.visible {
                ShowWindow(self.hwnd, SW_HIDE);
                self.visible = false;
            }
        }

        unsafe fn present(&mut self, hdc_screen: Hdc, x: i32, y: i32, w: u32, h: u32) {
            let pt_dst = Point { x, y };
            let sz = Size { cx: w as i32, cy: h as i32 };
            let pt_src = Point { x: 0, y: 0 };
            let blend = BlendFunction {
                blend_op: AC_SRC_OVER,
                blend_flags: 0,
                source_constant_alpha: 255,
                alpha_format: AC_SRC_ALPHA,
            };
            UpdateLayeredWindow(self.hwnd, hdc_screen, &pt_dst, &sz, self.hdc_mem, &pt_src, 0, &blend, ULW_ALPHA);
            if !self.visible {
                ShowWindow(self.hwnd, SW_SHOWNA);
                SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                self.visible = true;
            }
        }

        unsafe fn ensure_topmost(&self) {
            if self.visible {
                SetWindowPos(self.hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
        }
    }

    impl Drop for SlotWindow {
        fn drop(&mut self) {
            unsafe {
                if !self.hdc_mem.is_null() {
                    if !self.old_obj.is_null() {
                        SelectObject(self.hdc_mem, self.old_obj);
                    }
                    if !self.hbmp.is_null() {
                        DeleteObject(self.hbmp);
                    }
                    DeleteDC(self.hdc_mem);
                }
                if !self.hwnd.is_null() {
                    DestroyWindow(self.hwnd);
                }
            }
        }
    }

    fn read_u64_volatile(ptr: *const u64) -> u64 {
        unsafe { std::ptr::read_volatile(ptr) }
    }

    pub fn run() {
        unsafe {
            let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);

            let shm_name = to_wide(SHM_NAME);
            let evt_name = to_wide(EVENT_NAME);

            // Wait briefly for host to finish creating the shared-memory section.
            let mut h_map: Handle = null_mut();
            for _ in 0..40 {
                h_map = OpenFileMappingW(FILE_MAP_READ, 0, shm_name.as_ptr());
                if !h_map.is_null() {
                    break;
                }
                Sleep(50);
            }
            if h_map.is_null() {
                log_err("Could not open shared memory mapping Local\\KittyCursorOverlayV1.");
                return;
            }

            let base = MapViewOfFile(h_map, FILE_MAP_READ, 0, 0, SHM_TOTAL_BYTES);
            if base.is_null() {
                CloseHandle(h_map);
                log_err("MapViewOfFile failed.");
                return;
            }

            let header = &*(base as *const ShmHeader);
            if header.magic != SHM_MAGIC || header.version != SHM_VERSION || header.slot_count as usize != SLOT_COUNT {
                UnmapViewOfFile(base as *const c_void);
                CloseHandle(h_map);
                log_err("Shared memory header validation failed.");
                return;
            }

            let parent_pid = std::ptr::read_volatile(&header.parent_pid);
            let h_parent = if parent_pid != 0 {
                OpenProcess(SYNCHRONIZE, 0, parent_pid)
            } else {
                null_mut()
            };
            let h_event = OpenEventW(SYNCHRONIZE, 0, evt_name.as_ptr());

            let hinst = GetModuleHandleW(null());
            let class_name = to_wide("KittyCursorUiAccessSlot");
            let wc = WndClassExW {
                cb_size: std::mem::size_of::<WndClassExW>() as u32,
                style: 0,
                lpfn_wnd_proc: wnd_proc,
                cb_cls_extra: 0,
                cb_wnd_extra: 0,
                h_instance: hinst,
                h_icon: null_mut(),
                h_cursor: null_mut(),
                hbr_background: null_mut(),
                lpsz_menu_name: null(),
                lpsz_class_name: class_name.as_ptr(),
                h_icon_sm: null_mut(),
            };
            RegisterClassExW(&wc);

            let hdc_screen = GetDC(null_mut());
            let mut slots: Vec<SlotWindow> = Vec::with_capacity(SLOT_COUNT);
            for &(mw, mh) in &SLOT_MAX_DIMS {
                match SlotWindow::new(&class_name, hinst, hdc_screen, mw, mh) {
                    Ok(sw) => slots.push(sw),
                    Err(e) => {
                        log_err(e);
                        slots.clear();
                        ReleaseDC(null_mut(), hdc_screen);
                        if !h_event.is_null() { CloseHandle(h_event); }
                        if !h_parent.is_null() { CloseHandle(h_parent); }
                        UnmapViewOfFile(base as *const c_void);
                        CloseHandle(h_map);
                        return;
                    }
                }
            }

            let mut wait_handles: Vec<Handle> = Vec::with_capacity(2);
            if !h_event.is_null() { wait_handles.push(h_event); }
            if !h_parent.is_null() { wait_handles.push(h_parent); }

            let mut msg = std::mem::zeroed::<Msg>();
            let mut topmost_tick: u32 = 0;

            loop {
                while PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE) != 0 {
                    if msg.message == WM_QUIT {
                        break;
                    }
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                if std::ptr::read_volatile(&header.shutdown) != 0 {
                    break;
                }
                if !h_parent.is_null() && WaitForSingleObject(h_parent, 0) == WAIT_OBJECT_0 {
                    break;
                }

                let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
                let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
                let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1);
                let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1);
                let min_x = vx - 640;
                let max_x = vx + vw + 640;
                let min_y = vy - 640;
                let max_y = vy + vh + 640;

                for s_idx in 0..SLOT_COUNT {
                    let meta_ptr = base.add(HEADER_SIZE + s_idx * SLOT_META_SIZE) as *const SlotMeta;
                    let seq1 = read_u64_volatile(&(*meta_ptr).seq);
                    if (seq1 & 1) != 0 || seq1 == slots[s_idx].last_seq {
                        continue;
                    }
                    fence(Ordering::Acquire);

                    let vis = std::ptr::read_volatile(&(*meta_ptr).visible) != 0;
                    let x = std::ptr::read_volatile(&(*meta_ptr).x);
                    let y = std::ptr::read_volatile(&(*meta_ptr).y);
                    let w = std::ptr::read_volatile(&(*meta_ptr).w);
                    let h = std::ptr::read_volatile(&(*meta_ptr).h);
                    let data_off = std::ptr::read_volatile(&(*meta_ptr).data_offset) as usize;

                    if !vis {
                        fence(Ordering::Acquire);
                        if read_u64_volatile(&(*meta_ptr).seq) == seq1 {
                            slots[s_idx].hide();
                            slots[s_idx].last_seq = seq1;
                        }
                        continue;
                    }

                    if !protocol::validate_slot_dims(s_idx, w, h) {
                        continue;
                    }
                    let expected_off = protocol::slot_data_offset(s_idx);
                    if data_off != expected_off {
                        continue;
                    }
                    let cap = protocol::slot_capacity_bytes(s_idx);
                    if data_off + cap > SHM_TOTAL_BYTES {
                        continue;
                    }

                    let src_stride = (w as usize) * 4;
                    let dst_stride = (slots[s_idx].max_w as usize) * 4;
                    let src_base = base.add(data_off);
                    let dst_base = slots[s_idx].bits;
                    for row in 0..(h as usize) {
                        std::ptr::copy_nonoverlapping(
                            src_base.add(row * src_stride),
                            dst_base.add(row * dst_stride),
                            src_stride,
                        );
                    }

                    fence(Ordering::Acquire);
                    let seq2 = read_u64_volatile(&(*meta_ptr).seq);
                    if seq1 == seq2 && x >= min_x && x <= max_x && y >= min_y && y <= max_y {
                        slots[s_idx].present(hdc_screen, x, y, w, h);
                        slots[s_idx].last_seq = seq2;
                    }
                }

                // Periodically re-assert topmost so elevated windows never bury the helper.
                topmost_tick = topmost_tick.wrapping_add(1);
                if topmost_tick % 30 == 0 {
                    for sw in &slots {
                        sw.ensure_topmost();
                    }
                }

                if wait_handles.is_empty() {
                    Sleep(16);
                } else {
                    MsgWaitForMultipleObjects(wait_handles.len() as u32, wait_handles.as_ptr(), 0, 100, QS_ALLINPUT);
                }
            }

            slots.clear();
            ReleaseDC(null_mut(), hdc_screen);
            if !h_event.is_null() { CloseHandle(h_event); }
            if !h_parent.is_null() { CloseHandle(h_parent); }
            UnmapViewOfFile(base as *const c_void);
            CloseHandle(h_map);
        }
    }
}

fn main() {
    #[cfg(windows)]
    win::run();
}
