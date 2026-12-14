#[cfg(not(target_os = "android"))]
mod backend {
    use keyring::Entry;

    fn entry(service: &str, user: &str) -> Result<Entry, String> {
        Entry::new(service, user).map_err(|error| error.to_string())
    }

    pub fn save(service: &str, user: &str, payload: &str) -> Result<(), String> {
        entry(service, user)?
            .set_password(payload)
            .map_err(|error| error.to_string())
    }

    pub fn load(service: &str, user: &str) -> Result<Option<String>, String> {
        match entry(service, user)?.get_password() {
            Ok(payload) => Ok(Some(payload)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    pub fn clear(service: &str, user: &str) -> Result<(), String> {
        match entry(service, user)?.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

#[cfg(target_os = "android")]
mod backend {
    use keyring_core::{Entry, get_default_store, set_default_store};
    use std::sync::OnceLock;

    static STORE_INIT: OnceLock<Result<(), String>> = OnceLock::new();

    fn ensure_store() -> Result<(), String> {
        STORE_INIT
            .get_or_init(|| {
                if get_default_store().is_some() {
                    return Ok(());
                }
                let store = android_native_keyring_store::Store::new()
                    .map_err(|error| error.to_string())?;
                set_default_store(store);
                Ok(())
            })
            .clone()
    }

    fn entry(service: &str, user: &str) -> Result<Entry, String> {
        ensure_store()?;
        Entry::new(service, user).map_err(|error| error.to_string())
    }

    pub fn save(service: &str, user: &str, payload: &str) -> Result<(), String> {
        entry(service, user)?
            .set_password(payload)
            .map_err(|error| error.to_string())
    }

    pub fn load(service: &str, user: &str) -> Result<Option<String>, String> {
        match entry(service, user)?.get_password() {
            Ok(payload) => Ok(Some(payload)),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    pub fn clear(service: &str, user: &str) -> Result<(), String> {
        match entry(service, user)?.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

pub fn save(service: &str, user: &str, payload: &str) -> Result<(), String> {
    backend::save(service, user, payload)
}

pub fn load(service: &str, user: &str) -> Result<Option<String>, String> {
    backend::load(service, user)
}

pub fn clear(service: &str, user: &str) -> Result<(), String> {
    backend::clear(service, user)
}

const LEGACY_SERVICE: &str = "com.dan.discensfatec";

pub fn load_migrating(service: &str, user: &str) -> Result<Option<String>, String> {
    if let Some(payload) = load(service, user)? {
        return Ok(Some(payload));
    }
    let Ok(Some(payload)) = load(LEGACY_SERVICE, user) else {
        return Ok(None);
    };
    save(service, user, &payload)?;
    let _ = clear(LEGACY_SERVICE, user);
    Ok(Some(payload))
}

pub fn clear_all(service: &str, user: &str) -> Result<(), String> {
    clear(service, user)?;
    let _ = clear(LEGACY_SERVICE, user);
    Ok(())
}
