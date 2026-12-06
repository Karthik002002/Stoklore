import CommonCrypto
import CryptoKit
import Foundation

/// Backup encryption - the SAME file format as Android's Seal.java, so a backup made on one phone opens on the
/// other: AES-256-GCM, key = PBKDF2-HMAC-SHA256(passphrase, salt, 210,000 rounds), 12-byte IV, and "data" =
/// ciphertext followed by the 16-byte tag (what Java's GCM produces).
enum Seal {
    static let iterations = 210_000

    static func salt() -> Data { Data((0..<16).map { _ in UInt8.random(in: 0...255) }) }

    static func key(_ pass: String, salt: Data, iterations: Int = iterations) -> Data? {
        let pw = Array(pass.utf8)
        var out = Data(count: 32)
        let rc = out.withUnsafeMutableBytes { o in
            salt.withUnsafeBytes { s in
                CCKeyDerivationPBKDF(CCPBKDFAlgorithm(kCCPBKDF2), pw.map { Int8(bitPattern: $0) }, pw.count,
                                     s.bindMemory(to: UInt8.self).baseAddress, salt.count, CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
                                     UInt32(iterations), o.bindMemory(to: UInt8.self).baseAddress, 32)
            }
        }
        return rc == kCCSuccess ? out : nil
    }

    static func seal(_ text: String, key: Data, salt: Data) -> String? {
        guard let box = try? AES.GCM.seal(Data(text.utf8), using: SymmetricKey(data: key)) else { return nil }
        let iv = Data(box.nonce), data = box.ciphertext + box.tag
        return "{\"app\":\"stoklore\",\"kind\":\"backup-enc\",\"v\":1,\"iter\":\(iterations),\"salt\":\"\(salt.base64EncodedString())\",\"iv\":\"\(iv.base64EncodedString())\",\"data\":\"\(data.base64EncodedString())\"}"
    }

    /// The backup inside a sealed file, or nil when the passphrase is wrong or the file was changed.
    static func open(_ sealed: String, pass: String) -> String? {
        guard let o = try? JSONSerialization.jsonObject(with: Data(sealed.utf8)) as? [String: Any],
              let iter = o["iter"] as? Int, iter >= 10_000, iter <= 5_000_000,
              let salt = Data(base64Encoded: o["salt"] as? String ?? ""), let iv = Data(base64Encoded: o["iv"] as? String ?? ""),
              let data = Data(base64Encoded: o["data"] as? String ?? ""), data.count > 16,
              let key = key(pass, salt: salt, iterations: iter),
              let nonce = try? AES.GCM.Nonce(data: iv),
              let box = try? AES.GCM.SealedBox(nonce: nonce, ciphertext: data.dropLast(16), tag: data.suffix(16)),
              let plain = try? AES.GCM.open(box, using: SymmetricKey(data: key)) else { return nil }
        return String(decoding: plain, as: UTF8.self)
    }
}

/// Secrets (the backup key + salt, the broker token) live in the Keychain, this device only.
enum Keychain {
    static func set(_ name: String, _ value: Data?) {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "stoklore", kSecAttrAccount as String: name]
        SecItemDelete(q as CFDictionary)
        guard let v = value else { return }
        var add = q
        add[kSecValueData as String] = v
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    static func get(_ name: String) -> Data? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "stoklore", kSecAttrAccount as String: name,
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }

    static func eraseAll() { SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "stoklore"] as CFDictionary) }
}
