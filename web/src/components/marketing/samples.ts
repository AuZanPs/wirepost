import type { CodeSample } from "@/components/ui/Code";
import { config } from "@/config";

const base = config.apiBase;

export const curlSample = `# 1. Publish an event once. Wirepost fans it out to every subscribed endpoint.
curl -X POST "${base}/v1/apps/acme-corp/messages" \\
  -H "Authorization: Bearer $WIREPOST_SECRET_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: inv_1042-paid" \\
  -d '{
    "eventType": "invoice.paid",
    "eventId": "evt_inv_1042",
    "payload": { "invoiceId": "inv_1042", "amount": 4900, "currency": "usd" }
  }'

# 2. On the receiving side: recompute the signature with openssl.
SECRET="whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw"
KEY_HEX=$(printf '%s' "\${SECRET#whsec_}" | base64 -d | xxd -p -c 256)
printf '%s.%s.%s' "$WEBHOOK_ID" "$WEBHOOK_TIMESTAMP" "$BODY" \\
  | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$KEY_HEX" -binary \\
  | base64   # must equal the part after "v1," in webhook-signature`;

export const nodeSample = `// publish.mjs (Node 18+, no SDK required)
const res = await fetch("${base}/v1/apps/acme-corp/messages", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.WIREPOST_SECRET_KEY}\`,
    "Content-Type": "application/json",
    "Idempotency-Key": "inv_1042-paid",
  },
  body: JSON.stringify({
    eventType: "invoice.paid",
    payload: { invoiceId: "inv_1042", amount: 4900, currency: "usd" },
  }),
});
const message = await res.json(); // { id: "msg_...", deliveryCount: 3, ... }

// verify.mjs (receiver): Standard Webhooks signature check
import crypto from "node:crypto";

export function verify(secret, headers, rawBody) {
  const id = headers["webhook-id"];
  const ts = headers["webhook-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) throw new Error("stale timestamp");

  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(\`\${id}.\${ts}.\${rawBody}\`).digest("base64");

  const valid = headers["webhook-signature"].split(" ").some((part) => {
    const [version, sig] = part.split(",");
    return version === "v1" && sig.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  });
  if (!valid) throw new Error("invalid signature");
}`;

export const goSample = `// Publish
body := strings.NewReader(\`{"eventType":"invoice.paid","payload":{"invoiceId":"inv_1042","amount":4900}}\`)
req, _ := http.NewRequest("POST", "${base}/v1/apps/acme-corp/messages", body)
req.Header.Set("Authorization", "Bearer "+os.Getenv("WIREPOST_SECRET_KEY"))
req.Header.Set("Content-Type", "application/json")
req.Header.Set("Idempotency-Key", "inv_1042-paid")
res, err := http.DefaultClient.Do(req)

// Verify (receiver)
func Verify(secret string, h http.Header, body []byte) error {
	id, ts := h.Get("webhook-id"), h.Get("webhook-timestamp")
	t, err := strconv.ParseInt(ts, 10, 64)
	if err != nil || math.Abs(float64(time.Now().Unix()-t)) > 300 {
		return errors.New("stale timestamp")
	}
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, "whsec_"))
	if err != nil {
		return err
	}
	mac := hmac.New(sha256.New, key)
	fmt.Fprintf(mac, "%s.%s.%s", id, ts, body)
	want := base64.StdEncoding.EncodeToString(mac.Sum(nil))
	for _, part := range strings.Fields(h.Get("webhook-signature")) {
		if v, sig, ok := strings.Cut(part, ","); ok && v == "v1" && hmac.Equal([]byte(sig), []byte(want)) {
			return nil
		}
	}
	return errors.New("invalid signature")
}`;

export const landingSamples: CodeSample[] = [
  { key: "curl", label: "curl", lang: "bash", code: curlSample, filename: "publish.sh" },
  { key: "node", label: "Node", lang: "js", code: nodeSample, filename: "publish.mjs" },
  { key: "go", label: "Go", lang: "go", code: goSample, filename: "main.go" },
];

export const pythonVerify = `import base64, hashlib, hmac, time

def verify(secret: str, headers: dict, raw_body: bytes) -> None:
    msg_id = headers["webhook-id"]
    ts = headers["webhook-timestamp"]
    if abs(time.time() - int(ts)) > 300:
        raise ValueError("stale timestamp")

    key = base64.b64decode(secret.removeprefix("whsec_"))
    signed = f"{msg_id}.{ts}.".encode() + raw_body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()

    for part in headers["webhook-signature"].split(" "):
        version, _, sig = part.partition(",")
        if version == "v1" and hmac.compare_digest(sig, expected):
            return
    raise ValueError("invalid signature")`;
