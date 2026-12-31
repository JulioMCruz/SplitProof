import pin from "./report-key.json" with { type: "json" };
import { message } from "./report-codec.js";
const decode = (s) => Uint8Array.from(atob(s), v => v.charCodeAt(0));
export async function authentic(report, expected = pin) {
    try {
        const { signature, ...payload } = report;
        if (typeof signature !== "string" || payload.issuer !== "splitproof.cc" || payload.signatureVersion !== 1 || payload.keyId !== expected.keyId)
            return false;
        const key = await crypto.subtle.importKey("spki", decode(expected.spki), "Ed25519", false, ["verify"]);
        return await crypto.subtle.verify("Ed25519", key, decode(signature), message(payload));
    }
    catch {
        return false;
    }
}
