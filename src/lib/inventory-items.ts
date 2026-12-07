import type { ChecklistSection } from "@/lib/types";

// The area overview can cover these details with a single photo. They stay
// available for a closer look, and items with their own evidence stay visible.
const EXTRA_ITEMS = new Set([
  "ceiling",
  "heating",
  "lighting",
  "switches/sockets",
  "curtains/blinds",
  "fixtures",
  "electricals",
  "room items",
  "bedroom items",
  "kitchen items",
  "bathroom items",
  "extractor fan",
  "worktops",
]);

export function hasInventoryNotes(section: ChecklistSection): boolean {
  return Boolean(
    section.condition_rating ||
    section.cleanliness_rating ||
    section.description ||
    section.flagged_for_maintenance,
  );
}

export function isExtraInventoryItem(section: ChecklistSection): boolean {
  return !section.is_custom && Boolean(section.section_template_id) &&
    !hasInventoryNotes(section) && EXTRA_ITEMS.has(section.section_name.trim().toLowerCase());
}
