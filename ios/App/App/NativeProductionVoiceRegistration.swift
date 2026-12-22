import Foundation

/// Exact server-authorized Consumer installation and App Attest key descriptor.
struct ProductionVoiceSession: Equatable {
    let actor: UUID
    let session: UUID
    let installation: UUID
    let estate: UUID
    let home: UUID
    let surface: Surface
    enum Surface { case consumer }
    let expiresAt: Date
}

struct ProductionVoiceKey: Equatable {
    let id: String
    let serverAttested: Bool
}
