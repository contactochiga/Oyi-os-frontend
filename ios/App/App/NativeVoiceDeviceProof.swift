import CryptoKit
import DeviceCheck
import Foundation

/// Native-only primitives. A future authenticated binding client owns key storage,
/// server challenge acquisition, expiry and verification results. Do not expose
/// these methods or attestation objects to the WebView.
@available(iOS 14.0, *)
enum NativeVoiceDeviceProof {
    enum Failure: Error { case unsupported, invalidChallenge, missingResult }
    enum Operation: String { case bind, refresh, revoke, answer }

    static func clientDataHash(challenge: Data, operation: Operation) throws -> Data {
        guard challenge.count == 32 else { throw Failure.invalidChallenge }
        var bytes = Data("oyi.native-voice.v1:".utf8)
        bytes.append(Data(operation.rawValue.utf8))
        bytes.append(0)
        bytes.append(challenge)
        return Data(SHA256.hash(data: bytes))
    }

    static func generateKey(completion: @escaping (Result<String, Error>) -> Void) {
        let service = DCAppAttestService.shared
        guard service.isSupported else { completion(.failure(Failure.unsupported)); return }
        service.generateKey { key, error in
            if let error { completion(.failure(error)) }
            else if let key, !key.isEmpty { completion(.success(key)) }
            else { completion(.failure(Failure.missingResult)) }
        }
    }

    static func attestNewKey(_ key: String, challenge: Data, completion: @escaping (Result<Data, Error>) -> Void) {
        let service = DCAppAttestService.shared
        guard service.isSupported else { completion(.failure(Failure.unsupported)); return }
        do {
            let hash = try clientDataHash(challenge: challenge, operation: .bind)
            service.attestKey(key, clientDataHash: hash) { proof, error in
                deliver(proof, error, completion)
            }
        } catch { completion(.failure(error)) }
    }

    static func assertOperation(_ operation: Operation, key: String, challenge: Data, completion: @escaping (Result<Data, Error>) -> Void) {
        let service = DCAppAttestService.shared
        guard service.isSupported else { completion(.failure(Failure.unsupported)); return }
        do {
            let hash = try clientDataHash(challenge: challenge, operation: operation)
            service.generateAssertion(key, clientDataHash: hash) { proof, error in
                deliver(proof, error, completion)
            }
        } catch { completion(.failure(error)) }
    }

    private static func deliver(_ proof: Data?, _ error: Error?, _ completion: (Result<Data, Error>) -> Void) {
        if let error { completion(.failure(error)) }
        else if let proof, !proof.isEmpty { completion(.success(proof)) }
        else { completion(.failure(Failure.missingResult)) }
    }
}
