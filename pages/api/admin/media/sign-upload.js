import { createHash } from "crypto";
import { z } from "zod";
import { methodNotAllowed, requireUser } from "../../../../lib/auth";
import { badRequest } from "../../../../lib/api";

const uploadSchema = z.object({ assetType: z.enum(["category", "product"]) }).strict();

export default async function handler(req, res) {
  const auth = await requireUser({ req, res }, ["ADMIN"]);
  if (!auth.user) return res.status(auth.status).json({ error: "Admin access is required." });
  if (req.method !== "POST") return methodNotAllowed(res, "POST");

  const parsed = uploadSchema.safeParse(req.body);
  if (!parsed.success) return badRequest(res, parsed.error.issues[0].message);

  const { CLOUDINARY_CLOUD_NAME: cloudName, CLOUDINARY_API_KEY: apiKey, CLOUDINARY_API_SECRET: apiSecret } = process.env;
  if (!cloudName || !apiKey || !apiSecret) {
    return res.status(503).json({ error: "Image uploads are not configured. Add the Cloudinary credentials to the server environment." });
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const assetFolder = parsed.data.assetType === "category" ? "categories" : "products";
  const folder = `earthyuja/catalog/${assetFolder}`;
  const parameters = { folder, timestamp };
  const stringToSign = Object.keys(parameters)
    .sort()
    .map(key => `${key}=${parameters[key]}`)
    .join("&");
  const signature = createHash("sha1").update(`${stringToSign}${apiSecret}`).digest("hex");

  return res.status(200).json({ cloudName, apiKey, timestamp, folder, signature });
}
