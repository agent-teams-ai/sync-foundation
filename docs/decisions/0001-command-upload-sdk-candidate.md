---
id: ADR-0001
type: adr
status: accepted
owner: architecture
summary: Keep portable settlement and optional PowerSync/Get Modular composition separate from the application-owned receiver and durable state.
---

# ADR-0001: First command-upload SDK candidate

Status: accepted architectural decision; the first delivery extracts only the
settlement and PowerSync upload path proved in the native fixture. The
portable package entry owns no SDK, database, process, queue or auth resource.
A separate PowerSync entry delegates to the native CRUD transaction; the
optional Get Modular entry supplies a feature-owned typed group. The owning
application provides the command decoder, current authorization, receipt
and durable conflict storage. Do not interpret the package's source presence
as FMS admission, public release, product adoption or an LMU proof.

The published 0.3.0 release and its [exact-main qualification](../integration/qualification.md#released-030-and-exact-main-qualification-2026-12-13) establish the adopted portable/PowerSync/GM boundary. Acceptance of this decision does not qualify any later candidate, connected-worker replacement or product adoption.
