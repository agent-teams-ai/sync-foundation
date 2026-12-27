import TextEncoding from "text-encoding";

type NativeDecoderConstructor = new (label?: string, options?: {
  fatal?: boolean; ignoreBOM?: boolean;
}) => TextDecoder;

declare global { var TextDecoder: NativeDecoderConstructor; }

// Root supplies a real registry implementation only when the runtime lacks it.
if (typeof globalThis.TextDecoder === "undefined") {
  globalThis.TextDecoder = TextEncoding.TextDecoder;
}

export function assertNativeDecoder(Decoder: NativeDecoderConstructor = globalThis.TextDecoder): void {
  const streamed = new Decoder("utf-8", { fatal: true });
  if (streamed.decode(new Uint8Array([0xe2, 0x82]), { stream: true }) !== "" ||
      streamed.decode(new Uint8Array([0xac])) !== "€" ||
      new Decoder().decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x61])) !== "a" ||
      new Decoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array([0xef, 0xbb, 0xbf, 0x61])) !== "\ufeffa") {
    throw new Error("native.decoder.invalid");
  }
  let refused = false;
  try { new Decoder("utf-8", { fatal: true }).decode(new Uint8Array([0xff])); }
  catch { refused = true; }
  if (!refused) { throw new Error("native.decoder.invalid"); }
}
