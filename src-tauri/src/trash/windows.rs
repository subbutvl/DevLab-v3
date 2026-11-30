//! The Windows Recycle Bin. The only module that may use `unsafe`, because the shell's
//! `IFileOperation` has no safe wrapper that can refuse a permanent delete.
#![allow(unsafe_code)]

use super::Failure;
use std::cell::Cell;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::rc::Rc;
use windows::core::{implement, Ref, Result, HRESULT, PCWSTR};
use windows::Win32::Foundation::E_ABORT;
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED,
    COINIT_DISABLE_OLE1DDE,
};
use windows::Win32::UI::Shell::{
    FileOperation, IFileOperation, IFileOperationProgressSink, IFileOperationProgressSink_Impl,
    IShellItem, SHCreateItemFromParsingName, FOFX_EARLYFAILURE, FOFX_RECYCLEONDELETE,
    FOF_ALLOWUNDO, FOF_NO_UI, TSF_DELETE_RECYCLE_IF_POSSIBLE,
};

#[derive(Default)]
struct Outcome {
    /// Windows was about to delete something for good, and we refused.
    refused: Cell<bool>,
    /// Windows created an item in the Recycle Bin. The only proof that it was recycled.
    recycled: Cell<bool>,
}

#[implement(IFileOperationProgressSink)]
struct Sink(Rc<Outcome>);

type Item<'a> = Ref<'a, IShellItem>;

#[allow(non_snake_case)] // the method names are COM's
impl IFileOperationProgressSink_Impl for Sink_Impl {
    fn PreDeleteItem(&self, flags: u32, _: Item<'_>) -> Result<()> {
        if flags & TSF_DELETE_RECYCLE_IF_POSSIBLE.0.unsigned_abs() == 0 {
            self.0.refused.set(true);
            return Err(E_ABORT.into());
        }
        Ok(())
    }

    /// The last call is for the item itself, so its answer counts.
    fn PostDeleteItem(&self, _: u32, _: Item<'_>, result: HRESULT, new: Item<'_>) -> Result<()> {
        self.0.recycled.set(result.is_ok() && new.is_some());
        Ok(())
    }

    fn StartOperations(&self) -> Result<()> {
        Ok(())
    }
    fn FinishOperations(&self, _: HRESULT) -> Result<()> {
        Ok(())
    }
    fn PreRenameItem(&self, _: u32, _: Item<'_>, _: &PCWSTR) -> Result<()> {
        Ok(())
    }
    fn PostRenameItem(
        &self,
        _: u32,
        _: Item<'_>,
        _: &PCWSTR,
        _: HRESULT,
        _: Item<'_>,
    ) -> Result<()> {
        Ok(())
    }
    fn PreMoveItem(&self, _: u32, _: Item<'_>, _: Item<'_>, _: &PCWSTR) -> Result<()> {
        Ok(())
    }
    fn PostMoveItem(
        &self,
        _: u32,
        _: Item<'_>,
        _: Item<'_>,
        _: &PCWSTR,
        _: HRESULT,
        _: Item<'_>,
    ) -> Result<()> {
        Ok(())
    }
    fn PreCopyItem(&self, _: u32, _: Item<'_>, _: Item<'_>, _: &PCWSTR) -> Result<()> {
        Ok(())
    }
    fn PostCopyItem(
        &self,
        _: u32,
        _: Item<'_>,
        _: Item<'_>,
        _: &PCWSTR,
        _: HRESULT,
        _: Item<'_>,
    ) -> Result<()> {
        Ok(())
    }
    fn PreNewItem(&self, _: u32, _: Item<'_>, _: &PCWSTR) -> Result<()> {
        Ok(())
    }
    fn PostNewItem(
        &self,
        _: u32,
        _: Item<'_>,
        _: &PCWSTR,
        _: &PCWSTR,
        _: u32,
        _: HRESULT,
        _: Item<'_>,
    ) -> Result<()> {
        Ok(())
    }
    fn UpdateProgress(&self, _: u32, _: u32) -> Result<()> {
        Ok(())
    }
    fn ResetTimer(&self) -> Result<()> {
        Ok(())
    }
    fn PauseTimer(&self) -> Result<()> {
        Ok(())
    }
    fn ResumeTimer(&self) -> Result<()> {
        Ok(())
    }
}

/// Call this on a thread of its own. Succeeds only if Windows reports the new item in the
/// Recycle Bin. A **file** can be gone even if this fails: see `keep_until_recycled`.
pub fn recycle(path: &Path) -> std::result::Result<(), Failure> {
    let outcome = Rc::new(Outcome::default());
    let performed = run(path, &outcome);
    if outcome.recycled.get() && !outcome.refused.get() && performed.is_ok() {
        return Ok(());
    }
    match performed {
        Err(error) if !outcome.refused.get() => Err(Failure::Other(error.to_string())),
        _ => Err(Failure::NotRecycled),
    }
}

fn run(path: &Path, outcome: &Rc<Outcome>) -> Result<()> {
    /// Dropped after everything that uses COM in `run_with_com`.
    struct Com;
    impl Drop for Com {
        fn drop(&mut self) {
            // SAFETY: only created after CoInitializeEx succeeded on this thread.
            unsafe { CoUninitialize() };
        }
    }

    // SAFETY: the thread is new, and `Com` balances this call.
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }.ok()?;
    let _com = Com;
    run_with_com(path, outcome)
}

fn run_with_com(path: &Path, outcome: &Rc<Outcome>) -> Result<()> {
    let name: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // SAFETY: COM is initialized on this thread, `name` ends with a zero and lives until
    // the end of this function, and the interfaces count their own references.
    unsafe {
        let operation: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
        // Not FOF_WANTNUKEWARNING: in spite of FOF_NO_UI, it opens a dialog in which the
        // user can delete the item for good.
        operation.SetOperationFlags(
            FOF_ALLOWUNDO | FOF_NO_UI | FOFX_EARLYFAILURE | FOFX_RECYCLEONDELETE,
        )?;
        let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(name.as_ptr()), None)?;
        let sink: IFileOperationProgressSink = Sink(Rc::clone(outcome)).into();
        operation.DeleteItem(&item, &sink)?;
        operation.PerformOperations()
    }
}
