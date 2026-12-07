import { friendlyError, requireAdmin } from "@/lib/actions/helpers";
import { organizationStoragePath } from "@/lib/organization";
import { IMAGE_MIME_TYPES, inspectUpload } from "@/lib/security/files";

const BUCKET = "inventory-photos";
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const MAX_BYTES = 3 * 1024 * 1024;

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  // Next may build Request.url with an internal hostname behind Vercel.
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host");
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim()
    || new URL(request.url).protocol.slice(0, -1);
  if (!host || request.headers.get("origin") !== `${protocol}://${host}`)
    return failure("Invalid request origin.", 403);

  const auth = await requireAdmin();
  if (!auth.ok) return failure(auth.error, 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return failure("No photo was received.", 400);
  }

  const id = form.get("id");
  const sectionId = form.get("section_id");
  const takenAt = form.get("taken_at");
  const file = form.get("file");
  if (
    typeof id !== "string" || !UUID.test(id) ||
    typeof sectionId !== "string" || !UUID.test(sectionId) ||
    typeof takenAt !== "string" || !Number.isFinite(Date.parse(takenAt))
  ) return failure("Invalid photo details.", 400);

  if (!(file instanceof File) || !file.size || file.size > MAX_BYTES)
    return failure("This photo could not be saved at its current size.", 400);

  const { supabase, organizationId } = auth;
  const [section, saved] = await Promise.all([
    supabase.from("checklist_sections").select("id").eq("id", sectionId).maybeSingle(),
    supabase.from("checklist_photos").select("*").eq("id", id)
      .eq("checklist_section_id", sectionId).maybeSingle(),
  ]);

  if (section.error) return failure(friendlyError(section.error), 500);
  if (!section.data) return failure("This item is no longer available.", 404);
  if (saved.error) return failure(friendlyError(saved.error), 500);
  if (saved.data) return Response.json({ photo: saved.data });

  const inspected = await inspectUpload(file, IMAGE_MIME_TYPES);
  if (!inspected.ok) return failure(inspected.error, 400);

  // Keep the object and row identifiers stable when a connection drops after
  // the write. Retrying the same shot cannot add it to the report twice.
  const path = organizationStoragePath(
    organizationId, sectionId, `${id}.${inspected.safeName.split(".").at(-1)}`,
  );
  const [upload, order] = await Promise.all([
    supabase.storage.from(BUCKET).upload(path, file, { contentType: inspected.contentType }),
    supabase.from("checklist_photos").select("sort_order").eq("checklist_section_id", sectionId)
      .order("sort_order", { ascending: false }).limit(1).maybeSingle(),
  ]);

  if (upload.error && upload.error.status !== 409 && upload.error.statusCode !== "Duplicate")
    return failure("The photo could not be uploaded.", 502);
  if (order.error) return failure(friendlyError(order.error), 500);

  const { data: photo, error } = await supabase
    .from("checklist_photos")
    .insert({
      id,
      checklist_section_id: sectionId,
      storage_path: `${BUCKET}/${path}`,
      file_size: file.size,
      taken_at: new Date(takenAt).toISOString(),
      sort_order: (order.data?.sort_order ?? 0) + 1,
    })
    .select("*")
    .single();

  if (error?.code === "23505") {
    const { data: repeated } = await supabase
      .from("checklist_photos")
      .select("*")
      .eq("id", id)
      .eq("checklist_section_id", sectionId)
      .maybeSingle();
    if (repeated) return Response.json({ photo: repeated });
  }
  if (error) return failure(friendlyError(error), 500);
  return Response.json({ photo });
}
