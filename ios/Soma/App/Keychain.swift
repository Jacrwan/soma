import Foundation
import Security
import SomaKit

/// The sign-in, kept in the Keychain on this device only: not in backups, not on other devices.
struct KeychainVault: SessionVault {
    var account = "session"
    private var item: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.somastudy.session", kSecAttrAccount as String: account] }

    func read() -> Session? {
        var query = item; query[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return try? JSONDecoder().decode(Session.self, from: data)
    }
    func write(_ session: Session?) {
        guard let session, let data = try? JSONEncoder().encode(session) else { SecItemDelete(item as CFDictionary); return }
        // Readable after the first unlock, so a pause from the Lock Screen can be saved.
        let value: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        if SecItemUpdate(item as CFDictionary, value as CFDictionary) == errSecItemNotFound { SecItemAdd(item.merging(value) { $1 } as CFDictionary, nil) }
    }
}
