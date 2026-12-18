# Consumer standard thread voice v1 (draft contract only)

The public Consumer app does not import this module or set a standard call flag. Flat 120 was one pilot, not the product scope. The existing Build 74 binary, pilot namespace and behavior are unchanged.

## Proposed server and client boundary

- Scope: an authorized, home-bound **direct** messages thread between a resident and Facility. Current Consumer actor, estate, home, counterpart and canonical thread ID all have to match the fresh authorized inbox. The server must resolve authenticated role and fresh membership independently on registration, start, acceptance and security-sensitive transitions. Peer display name, online presence, hardcoded home IDs and pilot data cannot grant access.
- The inbox may supply a server-authored `call_capability`: v1, standard mode, exact threadId, estateId, homeId, actorId, peerId, canStart/canReceive true and UTC expiresAt, at most two minutes ahead. Old, rejected, future-version, overlong, duplicate, or malformed grants are not usable. A fresh inbox without a grant, session/home change, disconnect or expiry invalidates local authority and requires a fresh read. Late responses are fenced by scope generation and request number.
- All v1 commands use `thread-voice:v1:*`. The bound register command carries threadId, estateId, homeId and peerId; the authenticated socket supplies actor identity. Start is a user gesture; it and all other commands request explicit acknowledgement. Incoming, state and signal events require the same thread/home and call ID; an incoming caller ID must match the counterpart. No default registration across homes. An assembled offer/answer goes only through the authorized call; the lane and its future media controller must enforce allowed role, scope and order.
- Only the same verified conversation renders its temporary call activity. A refused start is a dismissible caller-local failure when UI is wired and never a DM/history entry. Accepted state means answer consent, not connected audio. A future real media controller moves it to ongoing only once the peer connection reports connected and stops tracks and playback on terminal or local reset. No client-side persisted history, missed notification, video, push or background call is implied.

## Still needed before activation

Confirm standard inbox projection, Socket.IO registration/authentication and acknowledgement/timeout behavior on both surfaces; wire real foreground media under an approved default-off rollout flag, integrate the Messages view, and prove on a device (authorized cross-surface audio, active home switch, revocation, actual missed/answered history, error/cleanup races). Synthetic checks authenticate no production service and do not certify audio or history.
