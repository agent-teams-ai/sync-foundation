import TextEncoding from "text-encoding";

function check(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

// Call once per fresh Node process before loading the actual native entry.
export async function checkNativeDecoderGuard(
  mode: "existing" | "missing" | "supplied",
): Promise<void> {
  if (mode === "missing") {
    Reflect.deleteProperty(globalThis, "TextDecoder");
  }
  if (mode === "supplied") {
    globalThis.TextDecoder = class SuppliedDecoder extends TextEncoding.TextDecoder {};
  }
  const supplied = globalThis.TextDecoder;
  const { assertNativeDecoder } = await import("./native-runtime.ts");
  assertNativeDecoder(TextEncoding.TextDecoder);
  assertNativeDecoder();
  check(
    globalThis.TextDecoder === (mode === "missing" ? TextEncoding.TextDecoder : supplied),
    "Native entry must install only a missing decoder and preserve a supplied implementation",
  );
  console.log(
    JSON.stringify({
      mode,
      utf8Stream: true,
      fatalRefusal: true,
      bomStrip: true,
      bomRetain: true,
      realRegistryDecoder: true,
      suppliedPreserved: mode !== "missing",
    }),
  );
}
