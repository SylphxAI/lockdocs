//! Formally proved + TV-validated Silex cache-freshness & token-budget invariant kernels.
//!
//! Single source of truth: `budget_kernel.sx` (`proved=22, tv=6/6(structural=0)`), locked by
//! `budget_kernel.lock` and token-verified by `build.rs` (zero `include!`, zero `unsafe`).
#![forbid(unsafe_code)]
#![allow(clippy::collapsible_else_if, clippy::implicit_saturating_sub, reason = "verbatim proved Silex .sx expression")]

// @silex-generated-begin
#[inline]
#[must_use]
pub fn ld_cache_stale(format: u64, current_format: u64) -> u64 {
    if format < current_format {
        1
    } else {
        0
    }
}

#[inline]
#[must_use]
pub fn ld_cache_compatible(format: u64, min_trusted: u64, has_anchor: u64) -> u64 {
    if format >= min_trusted {
        if has_anchor != 0 {
            1
        } else {
            0
        }
    } else {
        0
    }
}

#[inline]
#[must_use]
pub fn ld_cache_needs_refresh(format: u64, current_format: u64, min_trusted: u64, explicit: u64, docs_sites_checked: u64, has_anchor: u64) -> u64 {
    if explicit != 0 {
        if format < current_format {
            1
        } else {
            if docs_sites_checked == 0 {
                1
            } else {
                0
            }
        }
    } else {
        if format >= min_trusted {
            if has_anchor != 0 {
                0
            } else {
                1
            }
        } else {
            1
        }
    }
}

#[inline]
#[must_use]
pub fn ld_budget_remaining(used: u64, budget: u64) -> u64 {
    if used <= budget {
        budget - used
    } else {
        0
    }
}

#[inline]
#[must_use]
pub fn ld_budget_admit(used: u64, cost: u64, budget: u64) -> u64 {
    if used <= budget {
        let rem = budget - used;
        if cost <= rem {
            1
        } else {
            0
        }
    } else {
        0
    }
}

#[inline]
#[must_use]
pub fn ld_budget_clamp(requested: u64, hard_max: u64) -> u64 {
    if requested <= hard_max {
        requested
    } else {
        hard_max
    }
}

// @silex-generated-end
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn proved_budget_cache_invariants_hold_at_boundaries() {
        assert_eq!(ld_cache_stale(3, 4), 1);
        assert_eq!(ld_cache_stale(4, 4), 0);
        assert_eq!(ld_cache_compatible(4, 4, 1), 1);
        assert_eq!(ld_cache_compatible(4, 4, 0), 0);
        assert_eq!(ld_cache_compatible(3, 4, 1), 0);
        assert_eq!(ld_cache_needs_refresh(4, 4, 4, 1, 1, 0), 0);
        assert_eq!(ld_cache_needs_refresh(4, 4, 4, 1, 0, 1), 1);
        assert_eq!(ld_cache_needs_refresh(3, 4, 4, 1, 1, 1), 1);
        assert_eq!(ld_cache_needs_refresh(4, 5, 4, 0, 0, 1), 0);
        assert_eq!(ld_cache_needs_refresh(4, 5, 4, 0, 0, 0), 1);
        assert_eq!(ld_budget_remaining(u64::MAX, u64::MAX), 0);
        assert_eq!(ld_budget_remaining(200, 100), 0);
        assert_eq!(ld_budget_admit(u64::MAX - 5, 5, u64::MAX), 1);
        assert_eq!(ld_budget_admit(u64::MAX - 5, 6, u64::MAX), 0);
        assert_eq!(ld_budget_clamp(500, 200), 200);
        assert_eq!(ld_budget_clamp(100, 200), 100);
    }
}
