/// process_limit.rs
///
/// Synchronous concurrency limiter for PowerShell spawns.
/// Works inside `tokio::task::spawn_blocking` contexts where async is unavailable.
///
/// Wired directly into `run_powershell_with_timeout` — no call-site changes needed.

use std::sync::{Condvar, Mutex};

/// Maximum number of concurrent PowerShell processes allowed system-wide.
/// Prevents resource exhaustion from rapid concurrent frontend polling.
pub const MAX_CONCURRENT_PS: usize = 6;

struct PsLimiter {
    active: Mutex<usize>,
    cvar: Condvar,
}

impl PsLimiter {
    const fn new() -> Self {
        Self {
            active: Mutex::new(0),
            cvar: Condvar::new(),
        }
    }

    /// Block until a slot is available, then claim it.
    /// Returns a guard that releases the slot on drop.
    fn acquire(&'static self) -> PsPermit {
        let mut count = self.active.lock().expect("PS limiter lock poisoned");
        while *count >= MAX_CONCURRENT_PS {
            count = self.cvar.wait(count).expect("PS limiter condvar wait failed");
        }
        *count += 1;
        PsPermit { limiter: self }
    }
}

/// RAII guard — releases a slot when dropped.
pub struct PsPermit {
    limiter: &'static PsLimiter,
}

impl Drop for PsPermit {
    fn drop(&mut self) {
        let mut count = self.limiter.active.lock().expect("PS limiter lock poisoned");
        *count = count.saturating_sub(1);
        // Wake one waiting thread
        self.limiter.cvar.notify_one();
    }
}

static LIMITER: PsLimiter = PsLimiter::new();

/// Acquire a slot before spawning a PowerShell process.
/// Blocks (sync) if MAX_CONCURRENT_PS processes are already running.
/// The slot is released automatically when the returned `PsPermit` drops.
///
/// # Usage
/// ```rust
/// let _permit = acquire_ps_permit();  // blocks if all slots busy
/// // safe to spawn PS here — permit auto-released at end of scope
/// ```
pub fn acquire_ps_permit() -> PsPermit {
    LIMITER.acquire()
}

/// Returns the number of currently active PowerShell processes tracked by the limiter.
#[allow(dead_code)]
pub fn active_ps_count() -> usize {
    *LIMITER.active.lock().unwrap_or_else(|e| e.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_permit_acquisition_and_drop() {
        let initial = active_ps_count();
        {
            let _permit = acquire_ps_permit();
            assert_eq!(active_ps_count(), initial + 1);
        }
        assert_eq!(active_ps_count(), initial);
    }
}

