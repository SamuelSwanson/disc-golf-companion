/**
 * Third-party instructional creators. A URL is listed only when it was confirmed as the
 * creator's own (linked from their channel/site, or from a clearly authoritative source).
 * Unverified creators are listed WITHOUT links; the UI shows "link pending verification".
 * Verification method is recorded in `notes`. Re-check links before relying on them.
 */
import type { Creator } from "../schema";

export const ALL_CREATORS: Creator[] = [
  {
    id: "overthrow-disc-golf",
    name: "Overthrow Disc Golf",
    officialUrls: [
      { label: "YouTube channel", url: "https://www.youtube.com/@OverthrowDiscGolf" },
      { label: "Website / Academy", url: "https://overthrowdiscgolf.com/" },
      { label: "Instagram", url: "https://www.instagram.com/overthrowdiscgolf/" },
    ],
    verificationStatus: "verified",
    lastVerified: "2026-10-11",
    notes:
      "The YouTube channel's header links to overthrowdiscgolf.com, which redirects to overthrowdiscgolf.academy (a paid subscription course with a free trial and paid 1-on-1 coaching). The Instagram account is linked from the channel's video descriptions.",
  },
  {
    id: "blitzdg",
    name: "BlitzDG (Clint Easterly)",
    officialUrls: [
      { label: "YouTube channel", url: "https://www.youtube.com/@BlitzDG" },
      { label: "Instagram", url: "https://www.instagram.com/blitz_discgolf/" },
    ],
    verificationStatus: "verified",
    lastVerified: "2026-10-11",
    notes:
      "Infinite Discs' own blog profile of Clint Easterly links to youtube.com/@BlitzDG; the channel's header links to the Instagram account. Distance- and timing-focused instruction.",
  },
  {
    id: "seabass22",
    name: "Seabass22",
    officialUrls: [{ label: "YouTube channel (@seabas22)", url: "https://www.youtube.com/@seabas22" }],
    verificationStatus: "partly-verified",
    lastVerified: "2026-10-11",
    notes:
      "The handle is spelled @seabas22 (one 's'); the similar @Seabass22 handle is an unrelated gaming channel. The @seabas22 channel publishes disc golf drill videos, which matches how third-party guides describe Seabass22, but no independent official site linking to it was found.",
  },
  {
    id: "nick-krush",
    name: "Nick Krush",
    officialUrls: [
      { label: "YouTube channel", url: "https://www.youtube.com/@NickKrush.DGandFit" },
      { label: "Website", url: "https://nickkrush.com/" },
      { label: "Instagram", url: "https://www.instagram.com/nickkrush.dgandfit/" },
    ],
    verificationStatus: "verified",
    lastVerified: "2026-10-11",
    notes:
      "The channel and nickkrush.com link to each other, and the site links the Instagram account. The owner confirmed this is the 'Nick Crush' named in the project brief (2026-10-11).",
  },
  {
    id: "dg-spin-doctor",
    name: "DG Spin Doctor",
    officialUrls: [
      { label: "YouTube channel", url: "https://www.youtube.com/@dgspindoctor" },
      { label: "Patreon", url: "https://www.patreon.com/DGSpinDoctor" },
    ],
    verificationStatus: "partly-verified",
    lastVerified: "2026-10-11",
    notes:
      "Name confirmed by the owner (the brief's \"DG Doctor\" is DG Spin Doctor). YouTube @dgspindoctor is titled \"DG Spin Doctor\" and its About page links to patreon.com/DGSpinDoctor. Video content not yet reviewed; no specific videos linked yet.",
  },
];

export function getCreator(id: string): Creator | undefined {
  return ALL_CREATORS.find((c) => c.id === id);
}
