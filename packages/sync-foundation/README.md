# Sync Foundation (private candidate)

A small embedded SDK with independent portable, PowerSync and Get Modular
entries. The consumer owns its schema, command decoder, current authorization,
terminal receipt policy and durable receipt store. The SDK uses the existing
PowerSync FIFO transaction and completes it only after owner submission and
durable receipt persistence. A thrown submission or persistence error leaves the
original queue entry available for replay. No second queue, database or server.

The first qualified profile uses one allowlisted insert per transaction.
The host retains its current scope until upload finishes; account switching,
exclusive uploader handoff and LMU live replacement require separate lifecycle
qualification. This candidate is private, not an npm release or production
admission. The root entry requires neither PowerSync nor Get Modular.
