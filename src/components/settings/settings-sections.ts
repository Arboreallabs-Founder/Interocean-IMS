import {
  BadgeCheck,
  Coins,
  FileText,
  Inbox,
  KeyRound,
  Layers,
  ListChecks,
  MapPin,
  Palette,
  PlugZap,
  Shield,
  Tags,
  User,
  UsersRound,
  Zap,
  type LucideIcon,
} from 'lucide-react';

/**
 * Settings information architecture for the redesigned page.
 *
 * The flat tab strip became a grouped left rail with a new Overview
 * landing. The URL query param stays `?tab=` (deep-linkable, and it
 * keeps the existing links in sidebar.tsx / header.tsx working) — we
 * just map the old values onto the new sections.
 */
export const SETTINGS_SECTIONS = [
  'profile',
  'security',
  'appearance',
  'locations',
  'grades',
  'entry-fields',
  'approvals',
  'whatsapp',
  'templates',
  'quick-replies',
  'inbox',
  'fields',
  'deals',
  'members',
  'api',
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const DEFAULT_SECTION: SettingsSection = 'profile';

/** Rail grouping. Everything outside 'account' is for admins only. */
export interface SectionMeta {
  id: SettingsSection;
  label: string;
  icon: LucideIcon;
  group: 'account' | 'coal' | 'workspace';
  /** Belongs to a CRM screen the coal system does not show. */
  hidden?: boolean;
}

export const SECTION_META: Record<SettingsSection, SectionMeta> = {
  profile: { id: 'profile', label: 'Your profile', icon: User, group: 'account' },
  security: { id: 'security', label: 'Login & security', icon: Shield, group: 'account' },
  appearance: { id: 'appearance', label: 'Appearance', icon: Palette, group: 'account' },
  locations: { id: 'locations', label: 'Locations', icon: MapPin, group: 'coal' },
  grades: { id: 'grades', label: 'Coal grades', icon: Layers, group: 'coal' },
  'entry-fields': { id: 'entry-fields', label: 'Entry details', icon: ListChecks, group: 'coal' },
  approvals: { id: 'approvals', label: 'Approvals & limits', icon: BadgeCheck, group: 'coal' },
  whatsapp: { id: 'whatsapp', label: 'WhatsApp', icon: PlugZap, group: 'workspace' },
  templates: { id: 'templates', label: 'Templates', icon: FileText, group: 'workspace' },
  'quick-replies': { id: 'quick-replies', label: 'Quick replies', icon: Zap, group: 'workspace' },
  inbox: { id: 'inbox', label: 'Inbox', icon: Inbox, group: 'workspace' },
  fields: { id: 'fields', label: 'Fields & tags', icon: Tags, group: 'workspace', hidden: true },
  deals: { id: 'deals', label: 'Deals & currency', icon: Coins, group: 'workspace', hidden: true },
  members: { id: 'members', label: 'Team members', icon: UsersRound, group: 'workspace' },
  api: { id: 'api', label: 'API keys', icon: KeyRound, group: 'workspace' },
};

export const RAIL_GROUPS: { label: string | null; group: SectionMeta['group'] }[] = [
  { label: 'Account', group: 'account' },
  { label: 'Coal', group: 'coal' },
  { label: 'Workspace', group: 'workspace' },
];

function isSection(value: string | null): value is SettingsSection {
  return !!value && (SETTINGS_SECTIONS as readonly string[]).includes(value);
}

/** Sections this person can open, in rail order. */
export function visibleSections(isAdmin: boolean): SettingsSection[] {
  return SETTINGS_SECTIONS.filter((s) => {
    const { group, hidden } = SECTION_META[s];
    return !hidden && (isAdmin || group === 'account');
  });
}

/** Resolve a raw `?tab=` value. Anything unknown or not allowed opens the profile. */
export function resolveSection(raw: string | null, isAdmin: boolean): SettingsSection {
  return isSection(raw) && visibleSections(isAdmin).includes(raw) ? raw : DEFAULT_SECTION;
}
