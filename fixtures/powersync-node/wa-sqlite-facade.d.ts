/**
 * Fixture-only declaration for the untyped internal import in PowerSync Web 2.7.0.
 * WA-SQLite 2.0.10 exposes the runtime class but omits this subpath declaration.
 * The constructor and the public VFS contract are verified against:
 * https://github.com/powersync-ja/wa-sqlite/blob/v2.0.10/src/FacadeVFS.js
 * These are prototype methods, matching the pinned runtime class and permitting
 * PowerSync's subclass method overrides without weakening strict checking.
 * Remove when upstream publishes the missing declaration.
 */
declare module "@journeyapps/wa-sqlite/src/FacadeVFS.js" {
  import { Base } from "@journeyapps/wa-sqlite/src/VFS.js";

  export class FacadeVFS extends Base {
    constructor(name: string, module: object);
    getFilename(file: number): string;
    jOpen(name: string | null, file: number, flags: number, outFlags: DataView): number | Promise<number>;
    jDelete(name: string, syncDir: number): number | Promise<number>;
    jAccess(name: string, flags: number, result: DataView): number | Promise<number>;
    jFullPathname(name: string, out: Uint8Array): number | Promise<number>;
    jGetLastError(out: Uint8Array): number | Promise<number>;
    jClose(file: number): number | Promise<number>;
    jRead(file: number, data: Uint8Array, offset: number): number | Promise<number>;
    jWrite(file: number, data: Uint8Array, offset: number): number | Promise<number>;
    jTruncate(file: number, size: number): number | Promise<number>;
    jSync(file: number, flags: number): number | Promise<number>;
    jFileSize(file: number, size: DataView): number | Promise<number>;
    jLock(file: number, lock: number): number | Promise<number>;
    jUnlock(file: number, lock: number): number | Promise<number>;
    jCheckReservedLock(file: number, result: DataView): number | Promise<number>;
    jFileControl(file: number, operation: number, argument: DataView): number | Promise<number>;
    jSectorSize(file: number): number | Promise<number>;
    jDeviceCharacteristics(file: number): number | Promise<number>;
  }
}
