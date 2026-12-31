use super::mixer::Frame;
use std::time::{Duration, Instant};
use windows::{
    Win32::{
        Foundation::{HMODULE, RECT},
        Graphics::{
            Direct3D::D3D_DRIVER_TYPE_UNKNOWN,
            Direct3D11::{
                D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_BOX,
                D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAP_READ,
                D3D11_MAPPED_SUBRESOURCE, D3D11_RESOURCE_MISC_GENERATE_MIPS, D3D11_SDK_VERSION,
                D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT, D3D11_USAGE_STAGING, D3D11CreateDevice,
                ID3D11Device, ID3D11DeviceContext, ID3D11ShaderResourceView, ID3D11Texture2D,
            },
            Dxgi::{
                Common::{DXGI_FORMAT_B8G8R8A8_UNORM_SRGB, DXGI_SAMPLE_DESC},
                CreateDXGIFactory1, DXGI_ERROR_WAIT_TIMEOUT, DXGI_OUTDUPL_FRAME_INFO, IDXGIDevice,
                IDXGIFactory1, IDXGIOutput1, IDXGIOutputDuplication, IDXGIResource,
            },
        },
        Media::{timeBeginPeriod, timeEndPeriod},
        System::Performance::{QueryPerformanceCounter, QueryPerformanceFrequency},
    },
    core::{Error, Interface, Result},
};

const TARGET_WIDTH: u32 = 160;
const GPU_PRIORITY: i32 = 7;

pub enum Update {
    Fresh {
        acquired: Instant,
        age: Duration,
        missed: u32,
    },
    Unchanged,
    Outside,
}

struct Scratch {
    width: u32,
    height: u32,
    mipped: ID3D11Texture2D,
    view: ID3D11ShaderResourceView,
    level: u32,
    staging: ID3D11Texture2D,
    level_width: u32,
    level_height: u32,
}

struct TimerPrecision;

impl TimerPrecision {
    fn hold() -> Self {
        unsafe { timeBeginPeriod(1) };
        Self
    }
}

impl Drop for TimerPrecision {
    fn drop(&mut self) {
        unsafe { timeEndPeriod(1) };
    }
}

pub struct Capture {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    duplication: IDXGIOutputDuplication,
    pub bounds: RECT,
    scratch: Option<Scratch>,
    frame: Frame,
    region: RECT,
    _precision: TimerPrecision,
}

fn contains(bounds: &RECT, point: (i32, i32)) -> bool {
    point.0 >= bounds.left
        && point.0 < bounds.right
        && point.1 >= bounds.top
        && point.1 < bounds.bottom
}

fn since(presented: i64) -> Result<Duration> {
    if presented == 0 {
        return Ok(Duration::ZERO);
    }
    let (mut now, mut frequency) = (0, 0);
    unsafe {
        QueryPerformanceCounter(&mut now)?;
        QueryPerformanceFrequency(&mut frequency)?;
    }
    Ok(Duration::from_secs_f64(
        (now - presented).max(0) as f64 / frequency as f64,
    ))
}

impl Capture {
    pub fn open(point: (i32, i32)) -> Result<Self> {
        let factory: IDXGIFactory1 = unsafe { CreateDXGIFactory1()? };
        for adapter_index in 0.. {
            let Ok(adapter) = (unsafe { factory.EnumAdapters1(adapter_index) }) else {
                break;
            };
            for output_index in 0.. {
                let Ok(output) = (unsafe { adapter.EnumOutputs(output_index) }) else {
                    break;
                };
                let description = unsafe { output.GetDesc()? };
                if !contains(&description.DesktopCoordinates, point) {
                    continue;
                }
                let mut device = None;
                let mut context = None;
                unsafe {
                    D3D11CreateDevice(
                        &adapter,
                        D3D_DRIVER_TYPE_UNKNOWN,
                        HMODULE::default(),
                        D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                        None,
                        D3D11_SDK_VERSION,
                        Some(&mut device),
                        None,
                        Some(&mut context),
                    )?;
                }
                let device = device.ok_or_else(Error::empty)?;
                let priority = unsafe {
                    device
                        .cast::<IDXGIDevice>()?
                        .SetGPUThreadPriority(GPU_PRIORITY)
                };
                if let Err(error) = priority {
                    eprintln!("Ambient light runs at normal GPU priority: {error}");
                }
                let duplication =
                    unsafe { output.cast::<IDXGIOutput1>()?.DuplicateOutput(&device)? };
                return Ok(Self {
                    device,
                    context: context.ok_or_else(Error::empty)?,
                    duplication,
                    bounds: description.DesktopCoordinates,
                    scratch: None,
                    frame: Frame::default(),
                    region: RECT::default(),
                    _precision: TimerPrecision::hold(),
                });
            }
        }
        Err(Error::empty())
    }

    pub fn covers(&self, point: (i32, i32)) -> bool {
        contains(&self.bounds, point)
    }

    pub fn frame(&self) -> &Frame {
        &self.frame
    }

    pub fn update(&mut self, area: RECT, wait: Duration) -> Result<Update> {
        let region = RECT {
            left: area.left.max(self.bounds.left) - self.bounds.left,
            top: area.top.max(self.bounds.top) - self.bounds.top,
            right: area.right.min(self.bounds.right) - self.bounds.left,
            bottom: area.bottom.min(self.bounds.bottom) - self.bounds.top,
        };
        if region.right - region.left < 2 || region.bottom - region.top < 2 {
            return Ok(Update::Outside);
        }
        let mut information = DXGI_OUTDUPL_FRAME_INFO::default();
        let mut resource: Option<IDXGIResource> = None;
        match unsafe {
            self.duplication.AcquireNextFrame(
                wait.as_micros().div_ceil(1000) as u32,
                &mut information,
                &mut resource,
            )
        } {
            Err(error) if error.code() == DXGI_ERROR_WAIT_TIMEOUT => return Ok(Update::Unchanged),
            Err(error) => return Err(error),
            Ok(()) => {}
        }
        let acquired = Instant::now();
        let age = since(information.LastPresentTime)?;
        if information.LastPresentTime == 0 && region == self.region {
            unsafe { self.duplication.ReleaseFrame()? };
            return Ok(Update::Unchanged);
        }
        let copied = resource
            .ok_or_else(Error::empty)
            .and_then(|resource| resource.cast::<ID3D11Texture2D>())
            .and_then(|texture| self.downsample(&texture, region));
        unsafe { self.duplication.ReleaseFrame()? };
        copied?;
        self.region = region;
        Ok(Update::Fresh {
            acquired,
            age,
            missed: information.AccumulatedFrames.saturating_sub(1),
        })
    }

    fn downsample(&mut self, texture: &ID3D11Texture2D, region: RECT) -> Result<()> {
        let width = (region.right - region.left) as u32;
        let height = (region.bottom - region.top) as u32;
        if self
            .scratch
            .as_ref()
            .is_none_or(|scratch| scratch.width != width || scratch.height != height)
        {
            self.scratch = Some(self.scratch(width, height)?);
        }
        let scratch = self.scratch.as_ref().unwrap();
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        unsafe {
            self.context.CopySubresourceRegion(
                &scratch.mipped,
                0,
                0,
                0,
                0,
                texture,
                0,
                Some(&D3D11_BOX {
                    left: region.left as u32,
                    top: region.top as u32,
                    front: 0,
                    right: region.right as u32,
                    bottom: region.bottom as u32,
                    back: 1,
                }),
            );
            self.context.GenerateMips(&scratch.view);
            self.context.CopySubresourceRegion(
                &scratch.staging,
                0,
                0,
                0,
                0,
                &scratch.mipped,
                scratch.level,
                None,
            );
            self.context
                .Map(&scratch.staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))?;
        }
        let (columns, rows) = (scratch.level_width as usize, scratch.level_height as usize);
        self.frame.pixels.clear();
        for row in 0..rows {
            let line = unsafe {
                std::slice::from_raw_parts(
                    (mapped.pData as *const u8).add(row * mapped.RowPitch as usize),
                    columns * 4,
                )
            };
            self.frame.pixels.extend(
                line.as_chunks::<4>().0.iter().map(|pixel| {
                    (pixel[2] as u32) << 16 | (pixel[1] as u32) << 8 | pixel[0] as u32
                }),
            );
        }
        unsafe { self.context.Unmap(&scratch.staging, 0) };
        (self.frame.width, self.frame.height) = (columns, rows);
        Ok(())
    }

    fn scratch(&self, width: u32, height: u32) -> Result<Scratch> {
        let level = (width / TARGET_WIDTH).max(1).ilog2();
        let (level_width, level_height) = ((width >> level).max(1), (height >> level).max(1));
        let description = D3D11_TEXTURE2D_DESC {
            Width: width,
            Height: height,
            MipLevels: level + 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM_SRGB,
            SampleDesc: DXGI_SAMPLE_DESC {
                Count: 1,
                Quality: 0,
            },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
            CPUAccessFlags: 0,
            MiscFlags: D3D11_RESOURCE_MISC_GENERATE_MIPS.0 as u32,
        };
        let mut mipped = None;
        let mut view = None;
        let mut staging = None;
        unsafe {
            self.device
                .CreateTexture2D(&description, None, Some(&mut mipped))?;
            let mipped = mipped.as_ref().ok_or_else(Error::empty)?;
            self.device
                .CreateShaderResourceView(mipped, None, Some(&mut view))?;
            self.device.CreateTexture2D(
                &D3D11_TEXTURE2D_DESC {
                    Width: level_width,
                    Height: level_height,
                    MipLevels: 1,
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    MiscFlags: 0,
                    ..description
                },
                None,
                Some(&mut staging),
            )?;
        }
        Ok(Scratch {
            width,
            height,
            mipped: mipped.ok_or_else(Error::empty)?,
            view: view.ok_or_else(Error::empty)?,
            level,
            staging: staging.ok_or_else(Error::empty)?,
            level_width,
            level_height,
        })
    }
}
