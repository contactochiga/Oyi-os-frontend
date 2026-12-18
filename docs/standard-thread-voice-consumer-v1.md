# Consumer standard thread voice v1 (draft contract only)

The standard Consumer calls path remains disabled unless explicitly built with its separate standard flag; that flag is not set on any production service. Flat 120 was one pilot, not the product scope. The existing Build 74 binary, pilot namespace and behavior are unchanged.

## Proposed server and client boundary

- Scope: an authorized, home-bound **direct** messages thread between a resident and Facility. Current Consumer actor, estate, home, counterpart and canonical thread ID all have to match the fresh authorized inbox. The server must resolve authenticated role and fresh membership independently on registration, start, acceptance and security-sensitive transitions. Peer display name, online presence, hardcoded home IDs and pilot data cannot grant access.
- The inbox may supply a server-authored `call_capability`: v1, standard mode, exact threadId, estateId, homeId, actorId, peerId, canStart/canReceive true and UTC expiresAt, at most two minutes ahead. Old, rejected, future-version, overlong, duplicate, or malformed grants are not usable. A fresh inbox without a grant, session/home change, disconnect or expiry invalidates local authority and requires a fresh read. Late responses are fenced by scope generation and request number.
- All v1 commands use `thread-voice:v1:*`. The bound register command carries threadId, estateId, homeId and peerId; the authenticated socket supplies actor identity. Start is a user gesture; it and all other commands request explicit acknowledgement. Incoming, state and signal events require the same thread/home and call ID; an incoming caller ID must match the counterpart. No default registration across homes. An assembled offer/answer goes only through the authorized call; the lane and its future media controller must enforce allowed role, scope and order.
- Only the same verified conversation renders its temporary call activity. A refused start is a dismissible caller-local failure when UI is wired and never a DM/history entry. Accepted state means answer consent, not connected audio. A future real media controller moves it to ongoing only once the peer connection reports connected and stops tracks and playback on terminal or local reset. No client-side persisted history, missed notification, video, push or background call is implied.

## Still needed before activation

Confirm standard inbox projection, Socket.IO registration/authentication and acknowledgement/timeout behavior on both surfaces; review the default-off foreground media integration and prove on a device (authorized cross-surface audio, active home switch, revocation, actual missed/answered history, error/cleanup races). Synthetic checks authenticate no production service and do not certify audio or history.

## Standard Consumer integration draft

The selected direct Messages thread now requests `voice_thread_id` from the scoped inbox only when `NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE=true` is supplied to that build. This flag is unset by default, never turns on backend authority, and has not been set on any production service. Existing pilot state and namespace are not bridged into it. The portal puts the handset beside the selected peer and keeps temporary status local to that thread. A confirmed server history event only refreshes the authenticated thread; it never authors a record.

With the opt-in build used only in fixtures, the component wires audio-only foreground WebRTC after explicit microphone consent, requires relay ICE, supports both offer/answer directions, keeps candidate ordering, stops media on scope/revocation/background boundaries, and displays connected elapsed time only after the peer reports connected. There is no background, locked-screen, video or public production capability. Browser tones are best-effort where a prior gesture unlocked audio. Remote audio fidelity and application behavior on a physical iPhone remain unverified for standard calls.
