import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { isCloudinaryConfigured, uploadCrmFile } from "@/lib/cloudinary";
import { crmApiOff, getCrmActor } from "@/lib/crm/access";
import { logCrm } from "@/lib/crm/activity";

export const runtime = "nodejs";

const ALLOWED = /^(image\/(jpeg|png|webp|heic|heif|gif)|application\/pdf)$/;
const MAX_BYTES = 4_000_000;

/** Upload one photo or PDF to a client (and optionally one of their properties or quotes). */
export async function POST(req: NextRequest) {
  const actor = await getCrmActor();
  if (!actor) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const off = crmApiOff();
  if (off) return off;
  const db = getDb();
  if (!db) return NextResponse.json({ error: "The database is not configured." }, { status: 503 });
  if (!isCloudinaryConfigured()) {
    return NextResponse.json({ error: "File storage is not set up yet (Cloudinary keys are missing in Vercel)." }, { status: 503 });
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const customerId = String(form?.get("customerId") ?? "");
  const propertyId = String(form?.get("propertyId") ?? "") || null;
  const quoteId = String(form?.get("quoteId") ?? "") || null;
  if (!(file instanceof File) || !customerId) return NextResponse.json({ error: "No file received." }, { status: 400 });
  if (!ALLOWED.test(file.type)) return NextResponse.json({ error: "Only photos and PDFs can be uploaded." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "That file is over 4 MB." }, { status: 400 });

  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!customer) return NextResponse.json({ error: "Client not found." }, { status: 404 });
  if (propertyId) {
    const prop = await db.property.findFirst({ where: { id: propertyId, customerId }, select: { id: true } });
    if (!prop) return NextResponse.json({ error: "Property not found." }, { status: 404 });
  }

  let quoteNumber: number | null = null;
  if (quoteId) {
    const quote = await db.crmQuote.findFirst({ where: { id: quoteId, customerId }, select: { number: true } });
    if (!quote) return NextResponse.json({ error: "Quote not found." }, { status: 404 });
    quoteNumber = quote.number;
  }

  try {
    const uploaded = await uploadCrmFile(Buffer.from(await file.arrayBuffer()), `clients/${customerId}`);
    const fileName = file.name.replace(/[^\w.\- ]/g, "_").slice(0, 120) || "file";
    await db.crmAttachment.create({
      data: {
        customerId,
        propertyId,
        quoteId,
        url: uploaded.url,
        publicId: uploaded.publicId,
        fileName,
        contentType: file.type,
        bytes: uploaded.bytes,
        uploadedByName: actor.name,
      },
    });
    if (quoteId) await logCrm(db, actor, { entityType: "CrmQuote", entityId: quoteId }, "file_added", `Quote #${quoteNumber}: uploaded ${fileName} (staff only until shared)`);
    else await logCrm(db, actor, propertyId ? { entityType: "Property", entityId: propertyId } : { entityType: "Customer", entityId: customerId }, "file_added", `Uploaded ${fileName}`);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "The upload did not go through. Try again." }, { status: 502 });
  }
}
