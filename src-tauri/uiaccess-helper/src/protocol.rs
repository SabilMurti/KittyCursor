//! Shared memory protocol between `kitty-cursor.exe` (Medium IL WebView2 host)
//! and `kitty-overlay-uiaccess.exe` (pure Win32 UIAccess layered-window helper).
//!
//! Security model:
//! - Host creates the section RW with a strict current-user SID DACL.
//! - UIAccess helper opens the section READ-ONLY (`FILE_MAP_READ`).
//! - Helper ONLY reads validated pixel rectangles + screen coordinates and calls
//!   `UpdateLayeredWindow` on its own click-through HWNDs. Zero command execution.

pub const SHM_MAGIC: u32 = 0x4B43_5549; // "KCUI"
pub const SHM_VERSION: u32 = 1;
pub const SLOT_COUNT: usize = 4;

pub const SHM_NAME: &str = "Local\\KittyCursorOverlayV1";
pub const EVENT_NAME: &str = "Local\\KittyCursorOverlayFrameV1";

pub const SLOT_MAX_DIMS: [(u32, u32); SLOT_COUNT] = [
    (512, 512), // 0: main 3D pet
    (320, 320), // 1: companion 1
    (320, 320), // 2: companion 2
    (384, 384), // 3: toy / food bowl
];

pub const HEADER_SIZE: usize = 64;
pub const SLOT_META_SIZE: usize = 32;
pub const PIXELS_BASE_OFFSET: usize = HEADER_SIZE + SLOT_COUNT * SLOT_META_SIZE;

pub const fn slot_capacity_bytes(slot: usize) -> usize {
    let (w, h) = SLOT_MAX_DIMS[slot];
    (w as usize) * (h as usize) * 4
}

pub const fn slot_data_offset(slot: usize) -> usize {
    let mut off = PIXELS_BASE_OFFSET;
    let mut i = 0;
    while i < slot {
        off += slot_capacity_bytes(i);
        i += 1;
    }
    off
}

pub const SHM_TOTAL_BYTES: usize = slot_data_offset(SLOT_COUNT);

/// Fixed 64-byte header at offset 0.
#[repr(C)]
pub struct ShmHeader {
    pub magic: u32,
    pub version: u32,
    pub parent_pid: u32,
    pub shutdown: u32,
    pub frame_seq: u64,
    pub slot_count: u32,
    pub reserved0: u32,
    pub reserved: [u32; 8],
}

/// Fixed 32-byte metadata per slot starting at HEADER_SIZE.
/// Uses a seqlock: `seq` is odd while the writer updates pixels/coords, even when stable.
#[repr(C)]
pub struct SlotMeta {
    pub seq: u64,
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
    pub visible: u32,
    pub data_offset: u32,
}

#[inline]
pub fn validate_slot_dims(slot: usize, w: u32, h: u32) -> bool {
    if slot >= SLOT_COUNT {
        return false;
    }
    let (max_w, max_h) = SLOT_MAX_DIMS[slot];
    w > 0 && h > 0 && w <= max_w && h <= max_h
}

/// Converts RGBA pixels into top-down premultiplied BGRA suitable for GDI `UpdateLayeredWindow`.
/// Set `flip_y = true` for WebGL `readPixels` (bottom-up); `false` for Canvas2D `ImageData` (top-down).
#[allow(dead_code)]
#[inline]
pub fn convert_rgba_to_bgra(src: &[u8], dst: &mut [u8], w: u32, h: u32, flip_y: bool) -> bool {
    let uw = w as usize;
    let uh = h as usize;
    let stride = uw.checked_mul(4).unwrap_or(0);
    let total = stride.checked_mul(uh).unwrap_or(0);
    if stride == 0 || total == 0 || src.len() < total || dst.len() < total {
        return false;
    }
    for row in 0..uh {
        let src_row = if flip_y { uh - 1 - row } else { row };
        let s_off = src_row * stride;
        let d_off = row * stride;
        let s_line = &src[s_off..s_off + stride];
        let d_line = &mut dst[d_off..d_off + stride];
        let mut i = 0;
        while i < stride {
            d_line[i] = s_line[i + 2];     // B
            d_line[i + 1] = s_line[i + 1]; // G
            d_line[i + 2] = s_line[i];     // R
            d_line[i + 3] = s_line[i + 3]; // A
            i += 4;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn layout_sizes_and_offsets_are_exact() {
        assert_eq!(core::mem::size_of::<ShmHeader>(), HEADER_SIZE);
        assert_eq!(core::mem::size_of::<SlotMeta>(), SLOT_META_SIZE);
        assert_eq!(slot_data_offset(0), 64 + 4 * 32);
        assert_eq!(slot_data_offset(1), slot_data_offset(0) + 512 * 512 * 4);
        assert!(SHM_TOTAL_BYTES < 3 * 1024 * 1024);
    }

    #[test]
    fn rgba_to_bgra_flip_and_no_flip() {
        // 2x2: row 0 = [Red, Green], row 1 = [Blue, White]
        let src = [
            255, 0, 0, 255,   0, 255, 0, 255,
            0, 0, 255, 128,   10, 20, 30, 200,
        ];
        let mut dst_flip = [0u8; 16];
        assert!(convert_rgba_to_bgra(&src, &mut dst_flip, 2, 2, true));
        // Top row should be original row 1 in BGRA
        assert_eq!(&dst_flip[0..4], &[255, 0, 0, 128]);
        assert_eq!(&dst_flip[4..8], &[30, 20, 10, 200]);
        // Bottom row should be original row 0 in BGRA
        assert_eq!(&dst_flip[8..12], &[0, 0, 255, 255]);
        assert_eq!(&dst_flip[12..16], &[0, 255, 0, 255]);

        let mut dst_no_flip = [0u8; 16];
        assert!(convert_rgba_to_bgra(&src, &mut dst_no_flip, 2, 2, false));
        assert_eq!(&dst_no_flip[0..4], &[0, 0, 255, 255]);
    }

    #[test]
    fn validate_bounds_rejects_oversize_and_zero() {
        assert!(validate_slot_dims(0, 512, 512));
        assert!(!validate_slot_dims(0, 513, 100));
        assert!(!validate_slot_dims(1, 321, 100));
        assert!(!validate_slot_dims(0, 0, 100));
        assert!(!validate_slot_dims(9, 64, 64));
    }
}
