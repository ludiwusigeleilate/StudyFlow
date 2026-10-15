import Foundation
import Capacitor
import SQLite3
import Security
import WidgetKit

@objc(StudyFlowNativePlugin)
public class StudyFlowNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StudyFlowNativePlugin"
    public let jsName = "StudyFlowNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "secureGet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "secureSet", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "widget", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pinWidget", returnType: CAPPluginReturnPromise)
    ]
    private var database: OpaquePointer?
    private let queue = DispatchQueue(label: "com.studyflow.mobile.storage")
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    private let suite = "group.com.studyflow.mobile"
    private func checkedKey(_ call: CAPPluginCall) throws -> String {
        guard let key = call.getString("key"), key.range(of: "^[A-Za-z0-9_:.\\-]{1,180}$", options: .regularExpression) != nil else { throw failure("Invalid storage key") }
        return key
    }
    private func failure(_ message: String) -> NSError { NSError(domain: "StudyFlow", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
    private func openDatabase() throws {
        if database != nil { return }
        let directory = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        guard sqlite3_open(directory.appendingPathComponent("studyflow-mobile.sqlite").path, &database) == SQLITE_OK else { throw failure("Cannot open database") }
        guard sqlite3_exec(database, "CREATE TABLE IF NOT EXISTS records (key TEXT PRIMARY KEY NOT NULL,value TEXT NOT NULL)", nil, nil, nil) == SQLITE_OK else { throw failure("Cannot initialize database") }
    }
    private func statement(_ sql: String) throws -> OpaquePointer {
        try openDatabase(); var statement: OpaquePointer?
        guard sqlite3_prepare_v2(database, sql, -1, &statement, nil) == SQLITE_OK, let result = statement else { throw failure("Cannot prepare database statement") }
        return result
    }
    @objc public func get(_ call: CAPPluginCall) {
        queue.async { do {
            let key = try self.checkedKey(call), statement = try self.statement("SELECT value FROM records WHERE key=?")
            defer { sqlite3_finalize(statement) }
            sqlite3_bind_text(statement, 1, key, -1, self.transient)
            let status = sqlite3_step(statement)
            if status == SQLITE_ROW, let value = sqlite3_column_text(statement, 0) { call.resolve(["value": String(cString: value)]) }
            else if status == SQLITE_DONE { call.resolve(["value": NSNull()]) }
            else { throw self.failure("Cannot read database") }
        } catch { call.reject("Cannot read local database", nil, error) } }
    }
    @objc public func set(_ call: CAPPluginCall) {
        queue.async { do {
            let key = try self.checkedKey(call)
            guard let value = call.getString("value"), value.utf8.count <= 40_000_000, let data = value.data(using: .utf8), (try JSONSerialization.jsonObject(with: data)) is [String: Any] else { throw self.failure("Invalid database record") }
            let statement = try self.statement("INSERT OR REPLACE INTO records (key,value) VALUES (?,?)")
            defer { sqlite3_finalize(statement) }
            sqlite3_bind_text(statement, 1, key, -1, self.transient); sqlite3_bind_text(statement, 2, value, -1, self.transient)
            guard sqlite3_step(statement) == SQLITE_DONE else { throw self.failure("Cannot write database") }
            call.resolve()
        } catch { call.reject("Cannot save local database", nil, error) } }
    }
    @objc public func remove(_ call: CAPPluginCall) {
        queue.async { do {
            let key = try self.checkedKey(call), statement = try self.statement("DELETE FROM records WHERE key=?")
            defer { sqlite3_finalize(statement) }; sqlite3_bind_text(statement, 1, key, -1, self.transient)
            guard sqlite3_step(statement) == SQLITE_DONE else { throw self.failure("Cannot delete database record") }; call.resolve()
        } catch { call.reject("Cannot delete local record", nil, error) } }
    }
    private func query(_ key: String) -> [String: Any] { [kSecClass as String: kSecClassGenericPassword,kSecAttrService as String: "com.studyflow.mobile.credentials",kSecAttrAccount as String: key] }
    @objc public func secureGet(_ call: CAPPluginCall) {
        queue.async { do {
            let key = try self.checkedKey(call); var query = self.query(key)
            query[kSecReturnData as String] = true; query[kSecMatchLimit as String] = kSecMatchLimitOne
            var result: CFTypeRef?; let status = SecItemCopyMatching(query as CFDictionary, &result)
            if status == errSecItemNotFound { call.resolve(["value": NSNull()]); return }
            guard status == errSecSuccess, let data = result as? Data, let value = String(data: data, encoding: .utf8) else {
                NSLog("StudyFlow secure lookup failed (OSStatus %d)", status)
                throw self.failure("Secure storage unavailable")
            }
            call.resolve(["value": value])
        } catch { call.reject("Secure storage is unavailable; existing credentials were not overwritten", nil, error) } }
    }
    @objc public func secureSet(_ call: CAPPluginCall) {
        queue.async { do {
            let key = try self.checkedKey(call), query = self.query(key)
            guard let value = call.getString("value") else {
                let status = SecItemDelete(query as CFDictionary)
                guard status == errSecSuccess || status == errSecItemNotFound else { throw self.failure("Cannot remove secure credential") }; call.resolve(); return
            }
            guard let data = value.data(using: .utf8), data.count <= 20_000 else { throw self.failure("Credential too large") }
            let attributes: [String: Any] = [kSecValueData as String: data,kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
            var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
            if status == errSecItemNotFound { status = SecItemAdd(query.merging(attributes) { _, next in next } as CFDictionary, nil) }
            guard status == errSecSuccess else { throw self.failure("Cannot persist credentials") }; call.resolve()
        } catch { call.reject("Cannot save secure credentials", nil, error) } }
    }
    @objc public func widget(_ call: CAPPluginCall) {
        guard let summary = call.getString("summary"), let data = summary.data(using: .utf8), (try? JSONSerialization.jsonObject(with: data)) != nil else { call.reject("Invalid widget summary"); return }
        guard let defaults = UserDefaults(suiteName: suite) else { call.reject("Widget app group unavailable"); return }
        defaults.set(summary, forKey: "summary"); WidgetCenter.shared.reloadAllTimelines(); call.resolve()
    }
    @objc public func pinWidget(_ call: CAPPluginCall) { call.resolve(["supported": false]) }
}

class StudyFlowViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(StudyFlowNativePlugin())
        NSLog("StudyFlow native bridge registered")
    }
}
