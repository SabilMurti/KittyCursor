//! Privacy-safe Windows Core Audio peak meter (reads ONLY a single 0.0..=1.0 f32 volume peak).
//! Reads the MAX peak across ALL active render endpoints so Voicemeeter, Bluetooth, USB DACs,
//! HDMI, and separate Default Communication/Multimedia devices always drive Music Beat Bounce!
//! Zero audio recording, zero sample buffers, zero external crates.

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::ptr;

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const CLSID_MM_DEVICE_ENUMERATOR: Guid = Guid {
        data1: 0xBCDE0395,
        data2: 0xE52F,
        data3: 0x467C,
        data4: [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E],
    };
    const IID_IMM_DEVICE_ENUMERATOR: Guid = Guid {
        data1: 0xA95664D2,
        data2: 0x9614,
        data3: 0x4F35,
        data4: [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6],
    };
    const IID_IAUDIO_METER_INFORMATION: Guid = Guid {
        data1: 0xC02216F6,
        data2: 0x8C67,
        data3: 0x4B5B,
        data4: [0x9D, 0x00, 0xD0, 0x08, 0xE7, 0x3E, 0x00, 0x64],
    };

    const CLSCTX_ALL: u32 = 0x17;
    const COINIT_MULTITHREADED: u32 = 0x0;
    const E_RENDER: u32 = 0;
    const E_CONSOLE: u32 = 0;
    const E_MULTIMEDIA: u32 = 1;
    const DEVICE_STATE_ACTIVE: u32 = 0x1;
    const RPC_E_CHANGED_MODE: i32 = -2147417850; // 0x80010106

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
    }

    #[repr(C)]
    struct ComObj {
        vtbl: *const *const c_void,
    }

    unsafe fn release(obj: *mut c_void) {
        if !obj.is_null() {
            let vtbl = (*(obj as *const ComObj)).vtbl;
            let rel: extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
            rel(obj);
        }
    }

    unsafe fn activate_meter(device: *mut c_void) -> *mut c_void {
        if device.is_null() {
            return ptr::null_mut();
        }
        let dev_vtbl = (*(device as *const ComObj)).vtbl;
        let activate: extern "system" fn(
            *mut c_void,
            *const Guid,
            u32,
            *mut c_void,
            *mut *mut c_void,
        ) -> i32 = std::mem::transmute(*dev_vtbl.add(3));
        let mut meter: *mut c_void = ptr::null_mut();
        let hr = activate(
            device,
            &IID_IAUDIO_METER_INFORMATION,
            CLSCTX_ALL,
            ptr::null_mut(),
            &mut meter,
        );
        if hr >= 0 && !meter.is_null() { meter } else { ptr::null_mut() }
    }

    pub struct PeakMeter {
        meters: Vec<*mut c_void>,
    }

    unsafe impl Send for PeakMeter {}

    impl PeakMeter {
        pub fn open() -> Result<Self, String> {
            unsafe {
                let hr_init = CoInitializeEx(ptr::null_mut(), COINIT_MULTITHREADED);
                if hr_init < 0 && hr_init != RPC_E_CHANGED_MODE {
                    return Err(format!("CoInitializeEx failed: 0x{:08x}", hr_init as u32));
                }

                let mut enumerator: *mut c_void = ptr::null_mut();
                let hr = CoCreateInstance(
                    &CLSID_MM_DEVICE_ENUMERATOR,
                    ptr::null_mut(),
                    CLSCTX_ALL,
                    &IID_IMM_DEVICE_ENUMERATOR,
                    &mut enumerator,
                );
                if hr < 0 || enumerator.is_null() {
                    return Err(format!("CoCreateInstance failed: 0x{:08x}", hr as u32));
                }

                let enum_vtbl = (*(enumerator as *const ComObj)).vtbl;
                let mut meters: Vec<*mut c_void> = Vec::new();

                // 1. Enumerate ALL active render endpoints (catches Voicemeeter, USB, BT, HDMI, Speakers!)
                let enum_endpoints: extern "system" fn(*mut c_void, u32, u32, *mut *mut c_void) -> i32 =
                    std::mem::transmute(*enum_vtbl.add(3));
                let mut collection: *mut c_void = ptr::null_mut();
                if enum_endpoints(enumerator, E_RENDER, DEVICE_STATE_ACTIVE, &mut collection) >= 0 && !collection.is_null() {
                    let col_vtbl = (*(collection as *const ComObj)).vtbl;
                    let get_count: extern "system" fn(*mut c_void, *mut u32) -> i32 =
                        std::mem::transmute(*col_vtbl.add(3));
                    let get_item: extern "system" fn(*mut c_void, u32, *mut *mut c_void) -> i32 =
                        std::mem::transmute(*col_vtbl.add(4));
                    let mut count: u32 = 0;
                    if get_count(collection, &mut count) >= 0 {
                        let limit = count.min(12);
                        for idx in 0..limit {
                            let mut dev: *mut c_void = ptr::null_mut();
                            if get_item(collection, idx, &mut dev) >= 0 && !dev.is_null() {
                                let m = activate_meter(dev);
                                release(dev);
                                if !m.is_null() {
                                    meters.push(m);
                                }
                            }
                        }
                    }
                    release(collection);
                }

                // 2. Fallback to default eMultimedia / eConsole if collection returned none
                if meters.is_empty() {
                    let get_default: extern "system" fn(*mut c_void, u32, u32, *mut *mut c_void) -> i32 =
                        std::mem::transmute(*enum_vtbl.add(4));
                    for role in [E_MULTIMEDIA, E_CONSOLE] {
                        let mut device: *mut c_void = ptr::null_mut();
                        if get_default(enumerator, E_RENDER, role, &mut device) >= 0 && !device.is_null() {
                            let m = activate_meter(device);
                            release(device);
                            if !m.is_null() {
                                meters.push(m);
                            }
                        }
                    }
                }

                release(enumerator);
                if meters.is_empty() {
                    return Err("No active audio render endpoints found".to_string());
                }
                Ok(Self { meters })
            }
        }

        pub fn peak(&self) -> Result<f32, String> {
            unsafe {
                let mut max_val: f32 = 0.0;
                let mut ok_any = false;
                for &m in &self.meters {
                    if m.is_null() {
                        continue;
                    }
                    let vtbl = (*(m as *const ComObj)).vtbl;
                    let get_peak: extern "system" fn(*mut c_void, *mut f32) -> i32 =
                        std::mem::transmute(*vtbl.add(3));
                    let mut val: f32 = 0.0;
                    if get_peak(m, &mut val) >= 0 && val.is_finite() {
                        ok_any = true;
                        let c = val.clamp(0.0, 1.0);
                        if c > max_val {
                            max_val = c;
                        }
                    }
                }
                if !ok_any {
                    return Err("All audio peak meters returned errors".to_string());
                }
                Ok(max_val)
            }
        }
    }

    impl Drop for PeakMeter {
        fn drop(&mut self) {
            for m in self.meters.drain(..) {
                unsafe { release(m) };
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub struct PeakMeter;
    impl PeakMeter {
        pub fn open() -> Result<Self, String> {
            Err("Peak meter only supported on Windows".to_string())
        }
        pub fn peak(&self) -> Result<f32, String> {
            Ok(0.0)
        }
    }
}

pub use imp::PeakMeter;

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn peak_meter_reads_valid_range_or_errors_cleanly() {
        if let Ok(m) = PeakMeter::open() {
            let v = m.peak().expect("GetPeakValue failed");
            assert!((0.0..=1.0).contains(&v), "out of range peak: {v}");
        }
    }
}
