use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// A single cached value with a TTL.
struct CacheEntry<T: Clone> {
    value: T,
    cached_at: Instant,
    ttl: Duration,
}

impl<T: Clone> CacheEntry<T> {
    fn is_valid(&self) -> bool {
        self.cached_at.elapsed() < self.ttl
    }
}

/// A thread-safe TTL cache for a single value.
///
/// # Example
/// ```ignore
/// let cache: TtlCache<String> = TtlCache::new(Duration::from_secs(30));
/// cache.set("hello".to_string());
/// assert!(cache.get().is_some());
/// ```
pub struct TtlCache<T: Clone> {
    inner: Arc<Mutex<Option<CacheEntry<T>>>>,
    ttl: Duration,
}

impl<T: Clone> TtlCache<T> {
    pub fn new(ttl: Duration) -> Self {
        Self {
            inner: Arc::new(Mutex::new(None)),
            ttl,
        }
    }

    /// Get the cached value if it's still valid.
    pub fn get(&self) -> Option<T> {
        let guard = self.inner.lock().ok()?;
        guard.as_ref().and_then(|entry| {
            if entry.is_valid() {
                Some(entry.value.clone())
            } else {
                None
            }
        })
    }

    /// Store a value in the cache.
    pub fn set(&self, value: T) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = Some(CacheEntry {
                value,
                cached_at: Instant::now(),
                ttl: self.ttl,
            });
        }
    }

    /// Invalidate the cache.
    pub fn invalidate(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = None;
        }
    }

    /// Get a clone of the underlying Arc for sharing across threads.
    pub fn share(&self) -> Self {
        Self {
            inner: self.inner.clone(),
            ttl: self.ttl,
        }
    }
}

impl<T: Clone> Clone for TtlCache<T> {
    fn clone(&self) -> Self {
        self.share()
    }
}

/// Default maximum number of entries in `KeyedTtlCache` to prevent unbounded memory growth.
pub const DEFAULT_MAX_KEYED_CACHE_ENTRIES: usize = 512;

/// A generic keyed TTL cache (multiple independent entries by string key) with capacity bounds.
#[allow(dead_code)]
pub struct KeyedTtlCache<T: Clone> {
    inner: Arc<Mutex<HashMap<String, CacheEntry<T>>>>,
    ttl: Duration,
    max_entries: usize,
}

#[allow(dead_code)]
impl<T: Clone> KeyedTtlCache<T> {
    pub fn new(ttl: Duration) -> Self {
        Self::with_capacity(ttl, DEFAULT_MAX_KEYED_CACHE_ENTRIES)
    }

    pub fn with_capacity(ttl: Duration, max_entries: usize) -> Self {
        Self {
            inner: Arc::new(Mutex::new(HashMap::new())),
            ttl,
            max_entries: max_entries.max(1),
        }
    }

    pub fn get(&self, key: &str) -> Option<T> {
        let mut guard = self.inner.lock().ok()?;
        let valid = guard.get(key).map(|e| e.is_valid());
        match valid {
            Some(true) => guard.get(key).map(|e| e.value.clone()),
            Some(false) => {
                // Evict the stale entry to prevent unbounded growth
                guard.remove(key);
                None
            }
            None => None,
        }
    }

    pub fn set(&self, key: impl Into<String>, value: T) {
        let key = key.into();
        if let Ok(mut guard) = self.inner.lock() {
            if !guard.contains_key(&key) && guard.len() >= self.max_entries {
                guard.retain(|_, entry| entry.is_valid());
                while guard.len() >= self.max_entries {
                    if let Some(oldest_key) = guard
                        .iter()
                        .min_by_key(|(_, entry)| entry.cached_at)
                        .map(|(k, _)| k.clone())
                    {
                        guard.remove(&oldest_key);
                    } else {
                        break;
                    }
                }
            }
            guard.insert(
                key,
                CacheEntry {
                    value,
                    cached_at: Instant::now(),
                    ttl: self.ttl,
                },
            );
        }
    }

    pub fn invalidate(&self, key: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.remove(key);
        }
    }

    pub fn invalidate_all(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.clear();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ttl_cache_set_get_invalidate_and_share() {
        let cache = TtlCache::new(Duration::from_secs(10));
        assert_eq!(cache.get(), None);

        cache.set("cached_value".to_string());
        assert_eq!(cache.get(), Some("cached_value".to_string()));

        let shared = cache.clone();
        assert_eq!(shared.get(), Some("cached_value".to_string()));

        shared.invalidate();
        assert_eq!(cache.get(), None);
    }

    #[test]
    fn test_ttl_cache_expiration() {
        let cache = TtlCache::new(Duration::from_millis(15));
        cache.set(123u32);
        std::thread::sleep(Duration::from_millis(35));
        assert_eq!(cache.get(), None);
    }

    #[test]
    fn test_keyed_ttl_cache_operations_and_eviction() {
        let cache = KeyedTtlCache::new(Duration::from_secs(10));
        cache.set("k1", 10);
        cache.set("k2", 20);
        assert_eq!(cache.get("k1"), Some(10));
        assert_eq!(cache.get("k2"), Some(20));
        assert_eq!(cache.get("missing"), None);

        cache.invalidate("k1");
        assert_eq!(cache.get("k1"), None);
        assert_eq!(cache.get("k2"), Some(20));

        cache.invalidate_all();
        assert_eq!(cache.get("k2"), None);

        let short_cache = KeyedTtlCache::new(Duration::from_millis(15));
        short_cache.set("ephemeral", "v");
        std::thread::sleep(Duration::from_millis(35));
        assert_eq!(short_cache.get("ephemeral"), None);
    }

    #[test]
    fn test_keyed_ttl_cache_capacity_eviction() {
        let cache = KeyedTtlCache::with_capacity(Duration::from_secs(60), 2);
        cache.set("a", 1);
        std::thread::sleep(Duration::from_millis(5));
        cache.set("b", 2);
        std::thread::sleep(Duration::from_millis(5));
        cache.set("c", 3);

        // Oldest entry "a" should have been evicted
        assert_eq!(cache.get("a"), None);
        assert_eq!(cache.get("b"), Some(2));
        assert_eq!(cache.get("c"), Some(3));
    }
}
