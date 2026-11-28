# ADR-0001: First command-upload SDK candidate

Status: proposed. The owner-authorized first delivery extracts only the
settlement and PowerSync upload path proved in the native fixture. The
portable package entry owns no SDK, database, process, queue or auth resource.
A separate PowerSync entry delegates to the native CRUD transaction; the
optional Get Modular entry supplies a feature-owned typed group. The owning
application provides the command decoder, current authorization, receipt
and durable conflict storage. Do not interpret the package's source presence
as FMS admission, public release, product adoption or an LMU proof.
