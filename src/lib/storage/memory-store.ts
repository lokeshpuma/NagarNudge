import "server-only";
import { randomUUID } from "node:crypto";
import type {
  AgentRunSummary,
  DepartmentRecord,
  DepartmentRouteRecord,
  EventType,
  FixVerification,
  ImpactMetrics,
  IssueCategory,
  IssueMediaPublic,
  IssueStatus,
  Language,
  NearbyMatch,
  PhotoAnalysis,
  PublicIssueDetail,
  PublicIssueSummary,
  ReportDraftRecord,
  Severity,
  TimelineEventPublic,
} from "@/lib/domain/types";
import { isIssueOverdue } from "@/lib/utils/format";
import { AppError } from "@/lib/errors";
import { assertTransition } from "@/lib/domain/issues/transitions";
import type {
  ClaimedIssue,
  CreateIssueFromDraftParams,
  IssueListFilters,
  IssueListResult,
  NagarNudgeStore,
} from "@/lib/storage/types";

interface StoredIssue {
  id: string;
  publicCode: string;
  submissionId: string | null;
  draftId: string | null;
  citySlug: string;
  category: IssueCategory;
  severity: Severity;
  status: IssueStatus;
  previousStatus: IssueStatus | null;
  title: string;
  description: string;
  complaintEn: string;
  complaintKn: string | null;
  complaintLanguage: Language;
  lat: number;
  lng: number;
  addressLabel: string | null;
  wardCode: string | null;
  departmentId: string;
  slaDueAt: string;
  nextActionAt: string | null;
  escalationLevel: number;
  supportCount: number;
  isSample: boolean;
  isDemoTime: boolean;
  lastAuthorityActionAt: string | null;
  agentLockToken: string | null;
  agentLockUntil: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedClaimedAt: string | null;
  verifiedAt: string | null;
}

interface StoredMedia extends IssueMediaPublic {
  issueId: string;
  bytes: Uint8Array | null;
  storagePath: string;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function median(values: number[]): number | null {
  if (values.length < 2) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Number((((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2).toFixed(1));
  }
  return Number((sorted[mid] ?? 0).toFixed(1));
}

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 1,
  high: 2,
  medium: 3,
  low: 4,
};

const SEED_DEPARTMENTS: DepartmentRecord[] = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    slug: "roads-footpaths",
    name: "Roads & Footpaths (Demo)",
    citySlug: "bengaluru-demo",
    description: "Demo department for potholes, broken pavement, and road surface hazards.",
    slaHours: 48,
    escalationChain: [
      { level: 1, title: "Ward Supervisor (Demo)" },
      { level: 2, title: "Zone Engineer (Demo)" },
      { level: 3, title: "City Grievance Desk (Demo)" },
    ],
    isDemo: true,
    isActive: true,
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    slug: "solid-waste",
    name: "Solid Waste Management (Demo)",
    citySlug: "bengaluru-demo",
    description: "Demo department for uncollected garbage and illegal dumping.",
    slaHours: 24,
    escalationChain: [
      { level: 1, title: "Ward Supervisor (Demo)" },
      { level: 2, title: "Zone Sanitation Lead (Demo)" },
      { level: 3, title: "City Grievance Desk (Demo)" },
    ],
    isDemo: true,
    isActive: true,
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    slug: "street-lighting",
    name: "Street Lighting (Demo)",
    citySlug: "bengaluru-demo",
    description: "Demo department for non-functional streetlights and dark crossings.",
    slaHours: 36,
    escalationChain: [
      { level: 1, title: "Ward Electrical Lead (Demo)" },
      { level: 2, title: "Zone Engineer (Demo)" },
      { level: 3, title: "City Grievance Desk (Demo)" },
    ],
    isDemo: true,
    isActive: true,
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    slug: "water-drainage",
    name: "Water & Drainage (Demo)",
    citySlug: "bengaluru-demo",
    description: "Demo department for water pipe leaks, overflowing drains, and waterlogging.",
    slaHours: 24,
    escalationChain: [
      { level: 1, title: "Ward Supervisor (Demo)" },
      { level: 2, title: "Zone Hydraulics Engineer (Demo)" },
      { level: 3, title: "City Grievance Desk (Demo)" },
    ],
    isDemo: true,
    isActive: true,
  },
  {
    id: "11111111-1111-4111-8111-111111111105",
    slug: "general-civic",
    name: "General Civic Desk (Demo)",
    citySlug: "bengaluru-demo",
    description: "Configured fallback desk for categories without a specific route.",
    slaHours: 72,
    escalationChain: [
      { level: 1, title: "Ward Supervisor (Demo)" },
      { level: 2, title: "Zone Coordinator (Demo)" },
      { level: 3, title: "City Grievance Desk (Demo)" },
    ],
    isDemo: true,
    isActive: true,
  },
];

const SEED_ROUTES: DepartmentRouteRecord[] = [
  {
    id: "r1",
    citySlug: "bengaluru-demo",
    category: "pothole",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111101",
    priority: 100,
  },
  {
    id: "r2",
    citySlug: "bengaluru-demo",
    category: "garbage",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111102",
    priority: 100,
  },
  {
    id: "r3",
    citySlug: "bengaluru-demo",
    category: "illegal_dumping",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111102",
    priority: 100,
  },
  {
    id: "r4",
    citySlug: "bengaluru-demo",
    category: "streetlight",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111103",
    priority: 100,
  },
  {
    id: "r5",
    citySlug: "bengaluru-demo",
    category: "water_leak",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111104",
    priority: 100,
  },
  {
    id: "r6",
    citySlug: "bengaluru-demo",
    category: "drainage",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111104",
    priority: 100,
  },
  {
    id: "r7",
    citySlug: "bengaluru-demo",
    category: "other",
    wardCode: null,
    departmentId: "11111111-1111-4111-8111-111111111105",
    priority: 100,
  },
  {
    id: "r8",
    citySlug: "bengaluru-demo",
    category: "pothole",
    wardCode: "WARD-80",
    departmentId: "11111111-1111-4111-8111-111111111101",
    priority: 50,
  },
];

export class MemoryStore implements NagarNudgeStore {
  readonly adapter = "memory" as const;

  private departments: DepartmentRecord[] = [...SEED_DEPARTMENTS];
  private routes: DepartmentRouteRecord[] = [...SEED_ROUTES];
  private drafts = new Map<string, ReportDraftRecord>();
  private draftFiles = new Map<
    string,
    {
      bytes: Uint8Array;
      thumbBytes: Uint8Array;
      mimeType: "image/jpeg" | "image/png" | "image/webp";
    }
  >();
  private issues = new Map<string, StoredIssue>();
  private owners = new Map<string, string>();
  private media = new Map<string, StoredMedia[]>();
  private supports = new Set<string>();
  private events: Array<TimelineEventPublic & { idempotencyKey?: string }> = [];
  private idempotencyKeys = new Set<string>();
  private agentRuns: AgentRunSummary[] = [];
  private rateLimits = new Map<string, number>();
  private seq = 1001;
  private eventSeq = 1;

  constructor() {
    this.seed();
  }

  private seed(): void {
    this.drafts.clear();
    this.draftFiles.clear();
    this.issues.clear();
    this.owners.clear();
    this.media.clear();
    this.supports.clear();
    this.events = [];
    this.idempotencyKeys.clear();
    this.agentRuns = [];
    this.rateLimits.clear();
    this.seq = 1001;
    this.eventSeq = 1;

    const now = Date.now();
    const h = (hrs: number) => new Date(now + hrs * 3600_000).toISOString();
    const m = (mins: number) => new Date(now + mins * 60_000).toISOString();

    const samples: Array<
      Omit<
        StoredIssue,
        "submissionId" | "draftId" | "agentLockToken" | "agentLockUntil" | "lastAuthorityActionAt"
      > & { img: string; afterImg?: string }
    > = [
      {
        id: "22222222-2222-4222-8222-222222220001",
        publicCode: "NN-000101",
        citySlug: "bengaluru-demo",
        category: "pothole",
        severity: "high",
        status: "filed",
        previousStatus: null,
        title: "Deep pothole near bus stop approach",
        description:
          "Wide pothole spanning roughly one meter near the curbside lane slows two-wheelers.",
        complaintEn:
          "To: Roads & Footpaths (Demo)\nPlease inspect the deep pothole near Indiranagar 100 Feet Road bus stop approach (12.97840, 77.64080). This is a sample report stored inside NagarNudge.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9784,
        lng: 77.6408,
        addressLabel: "Indiranagar 100 Feet Road (Sample)",
        wardCode: "WARD-80",
        departmentId: "11111111-1111-4111-8111-111111111101",
        slaDueAt: h(4),
        nextActionAt: h(4),
        escalationLevel: 0,
        supportCount: 4,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-2),
        updatedAt: h(-2),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/pothole.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220002",
        publicCode: "NN-000102",
        citySlug: "bengaluru-demo",
        category: "garbage",
        severity: "medium",
        status: "acknowledged",
        previousStatus: null,
        title: "Overflowing waste pile at corner junction",
        description: "Mixed waste bags accumulating beside the collection point for two days.",
        complaintEn:
          "To: Solid Waste Management (Demo)\nUncollected garbage pile reported near Koramangala 4th Block junction (12.93520, 77.62450). Sample entry in NagarNudge.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9352,
        lng: 77.6245,
        addressLabel: "Koramangala 4th Block Corner (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111102",
        slaDueAt: h(10),
        nextActionAt: h(10),
        escalationLevel: 0,
        supportCount: 7,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-8),
        updatedAt: h(-5),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/garbage.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220003",
        publicCode: "NN-000103",
        citySlug: "bengaluru-demo",
        category: "pothole",
        severity: "critical",
        status: "in_progress",
        previousStatus: null,
        title: "Collapsed road patch on curve",
        description:
          "Sharp asphalt cavity on a busy turning lane creating immediate hazard for cyclists.",
        complaintEn:
          "To: Roads & Footpaths (Demo)\nOverdue road surface collapse reported near MG Road metro exit (12.97560, 77.60660). Sample entry in NagarNudge.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9756,
        lng: 77.6066,
        addressLabel: "MG Road Metro Curve (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111101",
        slaDueAt: h(-12),
        nextActionAt: m(-1),
        escalationLevel: 0,
        supportCount: 14,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-28),
        updatedAt: h(-14),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/pothole.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220004",
        publicCode: "NN-000104",
        citySlug: "bengaluru-demo",
        category: "streetlight",
        severity: "high",
        status: "escalated",
        previousStatus: "filed",
        title: "Dark stretch with three unlit poles",
        description:
          "Pedestrian footpath remains unlit after sunset across three consecutive lamp posts.",
        complaintEn:
          "To: Street Lighting (Demo)\nThree consecutive streetlights appear non-functional near Jayanagar 4th Block park edge (12.92500, 77.59380). Sample entry.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.925,
        lng: 77.5938,
        addressLabel: "Jayanagar 4th Block Park Edge (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111103",
        slaDueAt: h(-30),
        nextActionAt: m(-1),
        escalationLevel: 1,
        supportCount: 9,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-48),
        updatedAt: h(-12),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/streetlight.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220005",
        publicCode: "NN-000105",
        citySlug: "bengaluru-demo",
        category: "water_leak",
        severity: "high",
        status: "escalated",
        previousStatus: "acknowledged",
        title: "Continuous clean water pipe seepage",
        description: "Steady water flow escaping from roadside valve cover onto the carriageway.",
        complaintEn:
          "To: Water & Drainage (Demo)\nContinuous water leak near Malleshwaram 8th Cross (13.00310, 77.56430). Sample entry.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 13.0031,
        lng: 77.5643,
        addressLabel: "Malleshwaram 8th Cross (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111104",
        slaDueAt: h(-48),
        nextActionAt: m(-1),
        escalationLevel: 2,
        supportCount: 18,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-72),
        updatedAt: h(-8),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/water.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220006",
        publicCode: "NN-000106",
        citySlug: "bengaluru-demo",
        category: "drainage",
        severity: "medium",
        status: "resolved_claimed",
        previousStatus: null,
        title: "Blocked stormwater grate holding water",
        description: "Grate clogged with silt and leaves causing standing water after light rain.",
        complaintEn:
          "To: Water & Drainage (Demo)\nBlocked stormwater grate reported near HSR Layout Sector 2 (12.91160, 77.64740). Sample entry.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9116,
        lng: 77.6474,
        addressLabel: "HSR Layout Sector 2 (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111104",
        slaDueAt: h(-10),
        nextActionAt: null,
        escalationLevel: 0,
        supportCount: 6,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-36),
        updatedAt: h(-1),
        resolvedClaimedAt: h(-1),
        verifiedAt: null,
        img: "/images/samples/drainage.svg",
        afterImg: "/images/samples/repaired.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220007",
        publicCode: "NN-000107",
        citySlug: "bengaluru-demo",
        category: "pothole",
        severity: "high",
        status: "reopened",
        previousStatus: null,
        title: "Patched crater broke open again",
        description:
          "Loose gravel patch claimed resolved, but surface depression and debris remain.",
        complaintEn:
          "To: Roads & Footpaths (Demo)\nPreviously patched pothole near Whitefield Main Road junction (12.96980, 77.74990). Reopened sample scenario.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9698,
        lng: 77.7499,
        addressLabel: "Whitefield Main Road (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111101",
        slaDueAt: h(-24),
        nextActionAt: m(-1),
        escalationLevel: 1,
        supportCount: 11,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-60),
        updatedAt: m(-30),
        resolvedClaimedAt: h(-2),
        verifiedAt: null,
        img: "/images/samples/pothole.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220008",
        publicCode: "NN-000108",
        citySlug: "bengaluru-demo",
        category: "garbage",
        severity: "medium",
        status: "verified",
        previousStatus: null,
        title: "Market lane waste cleared and swept",
        description: "Overflowing bins behind bus bay have been emptied and pavement cleared.",
        complaintEn:
          "To: Solid Waste Management (Demo)\nWaste clearance sample report near Rajajinagar 2nd Block (12.99820, 77.55300).",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9982,
        lng: 77.553,
        addressLabel: "Rajajinagar 2nd Block (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111102",
        slaDueAt: h(-20),
        nextActionAt: null,
        escalationLevel: 0,
        supportCount: 8,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-50),
        updatedAt: h(-3),
        resolvedClaimedAt: h(-6),
        verifiedAt: h(-3),
        img: "/images/samples/garbage.svg",
        afterImg: "/images/samples/repaired.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220009",
        publicCode: "NN-000109",
        citySlug: "bengaluru-demo",
        category: "illegal_dumping",
        severity: "high",
        status: "filed",
        previousStatus: null,
        title: "Construction debris dumped on footpath",
        description: "Sacks of rubble blocking most of the pedestrian walkway near empty plot.",
        complaintEn:
          "To: Solid Waste Management (Demo)\nIllegal construction rubble dumping near Hebbal Flyover service road (13.03580, 77.59700). Sample entry.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 13.0358,
        lng: 77.597,
        addressLabel: "Hebbal Service Road (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111102",
        slaDueAt: h(-2),
        nextActionAt: m(-1),
        escalationLevel: 0,
        supportCount: 5,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-18),
        updatedAt: h(-18),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/garbage.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220010",
        publicCode: "NN-000110",
        citySlug: "bengaluru-demo",
        category: "drainage",
        severity: "critical",
        status: "in_progress",
        previousStatus: null,
        title: "Missing slab over open roadside drain",
        description: "Broken concrete cover exposes deep drain along school walking route.",
        complaintEn:
          "To: Water & Drainage (Demo)\nOpen roadside drain with broken slab near BTM 2nd Stage (12.91660, 77.61010). Sample entry.",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9166,
        lng: 77.6101,
        addressLabel: "BTM 2nd Stage Cross (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111104",
        slaDueAt: h(2),
        nextActionAt: h(2),
        escalationLevel: 0,
        supportCount: 16,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-6),
        updatedAt: h(-2),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/drainage.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220011",
        publicCode: "NN-000111",
        citySlug: "bengaluru-demo",
        category: "streetlight",
        severity: "low",
        status: "verified",
        previousStatus: null,
        title: "Flickering lamp post near park gate",
        description: "Intermittent bulb replaced and fixture stabilized at pedestrian entrance.",
        complaintEn:
          "To: Street Lighting (Demo)\nFlickering lamp post sample report near Basavanagudi Bugle Rock (12.94220, 77.56810).",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9422,
        lng: 77.5681,
        addressLabel: "Basavanagudi Park Gate (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111103",
        slaDueAt: h(-15),
        nextActionAt: null,
        escalationLevel: 0,
        supportCount: 3,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-44),
        updatedAt: h(-5),
        resolvedClaimedAt: h(-9),
        verifiedAt: h(-5),
        img: "/images/samples/streetlight.svg",
        afterImg: "/images/samples/repaired.svg",
      },
      {
        id: "22222222-2222-4222-8222-222222220012",
        publicCode: "NN-000112",
        citySlug: "bengaluru-demo",
        category: "other",
        severity: "low",
        status: "acknowledged",
        previousStatus: null,
        title: "Bent pedestrian crossing signpost",
        description: "Warning sign tilted sideways reducing visibility at intersection.",
        complaintEn:
          "To: General Civic Desk (Demo)\nBent crossing sign sample report near Shivajinagar Bus Stand approach (12.98570, 77.60570).",
        complaintKn: null,
        complaintLanguage: "en",
        lat: 12.9857,
        lng: 77.6057,
        addressLabel: "Shivajinagar Approach (Sample)",
        wardCode: null,
        departmentId: "11111111-1111-4111-8111-111111111105",
        slaDueAt: h(40),
        nextActionAt: h(40),
        escalationLevel: 0,
        supportCount: 2,
        isSample: true,
        isDemoTime: true,
        createdAt: h(-12),
        updatedAt: h(-4),
        resolvedClaimedAt: null,
        verifiedAt: null,
        img: "/images/samples/other.svg",
      },
    ];

    for (const s of samples) {
      const { img, afterImg, ...record } = s;
      this.issues.set(record.id, {
        ...record,
        submissionId: null,
        draftId: null,
        agentLockToken: null,
        agentLockUntil: null,
        lastAuthorityActionAt: null,
      });

      const list: StoredMedia[] = [
        {
          id: randomUUID(),
          issueId: record.id,
          kind: "before",
          url: img,
          thumbnailUrl: img,
          storagePath: img,
          mimeType: "image/jpeg",
          width: 800,
          height: 500,
          createdAt: record.createdAt,
          bytes: null,
        },
      ];
      if (afterImg) {
        list.push({
          id: randomUUID(),
          issueId: record.id,
          kind: "after",
          url: afterImg,
          thumbnailUrl: afterImg,
          storagePath: afterImg,
          mimeType: "image/jpeg",
          width: 800,
          height: 500,
          createdAt: record.resolvedClaimedAt ?? record.updatedAt,
          bytes: null,
        });
      }
      this.media.set(record.id, list);

      this.pushEvent({
        issueId: record.id,
        actorType: "citizen",
        actorLabel: "Citizen Reporter",
        eventType: "report_filed",
        message: "Sample report filed in NagarNudge.",
        reason: null,
        metadata: { isSample: true },
        createdAt: record.createdAt,
        idempotencyKey: `seed:${record.publicCode}:filed`,
      });
    }

    // Add key lifecycle events for demo richness
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220002",
      actorType: "authority",
      actorLabel: "Solid Waste Management (Demo)",
      eventType: "authority_acknowledged",
      message: "Sample acknowledgement recorded in Demo Authority Console.",
      reason: "Queued for next pickup route.",
      metadata: { isSample: true },
      createdAt: h(-5),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220003",
      actorType: "authority",
      actorLabel: "Roads & Footpaths (Demo)",
      eventType: "authority_in_progress",
      message: "Repair crew flagged in Demo Console.",
      reason: "Deadline has now passed without resolution evidence.",
      metadata: { isSample: true },
      createdAt: h(-14),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220004",
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: "agent_escalated",
      message: "Escalated to Level 1: Ward Electrical Lead (Demo).",
      reason: "Response deadline passed with no acknowledgement.",
      metadata: { level: 1, isSample: true },
      createdAt: h(-12),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220005",
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: "agent_escalated",
      message: "Escalated to Level 2: Zone Hydraulics Engineer (Demo).",
      reason: "Still unresolved after Level 1 grace period.",
      metadata: { level: 2, isSample: true },
      createdAt: h(-8),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220006",
      actorType: "authority",
      actorLabel: "Water & Drainage (Demo)",
      eventType: "resolution_claimed",
      message: "Marked resolved claimed with sample after-photo.",
      reason: "Grate cleared of leaves and debris.",
      metadata: { isSample: true },
      createdAt: h(-1),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220006",
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: "verification_passed",
      message: "AI verification passed — citizen confirmation required.",
      reason: "Sample before/after check suggests grate obstruction reduced.",
      metadata: {
        verdict: "fixed",
        confidence: 0.88,
        sameLocationLikely: true,
        needsHumanReview: false,
      },
      createdAt: m(-55),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220007",
      actorType: "authority",
      actorLabel: "Roads & Footpaths (Demo)",
      eventType: "resolution_claimed",
      message: "Marked resolved claimed with sample after-photo.",
      reason: "Temporary gravel fill placed.",
      metadata: { isSample: true },
      createdAt: h(-2),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220007",
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: "verification_failed_reopened",
      message: "Reopened after evidence check returned not_fixed.",
      reason: "Surface depression remains visible in after-photo.",
      metadata: {
        verdict: "not_fixed",
        confidence: 0.84,
        sameLocationLikely: true,
        needsHumanReview: false,
      },
      createdAt: m(-30),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220008",
      actorType: "citizen",
      actorLabel: "Citizen Reporter",
      eventType: "citizen_confirmed_fix",
      message: "Citizen confirmed the repair — issue marked verified.",
      reason: "Area looks clean in follow-up check.",
      metadata: { isSample: true },
      createdAt: h(-3),
    });
    this.pushEvent({
      issueId: "22222222-2222-4222-8222-222222220011",
      actorType: "citizen",
      actorLabel: "Citizen Reporter",
      eventType: "citizen_confirmed_fix",
      message: "Citizen confirmed repair — verified.",
      reason: null,
      metadata: { isSample: true },
      createdAt: h(-5),
    });
  }

  private pushEvent(input: {
    issueId: string;
    actorType: TimelineEventPublic["actorType"];
    actorLabel: string;
    eventType: EventType;
    message: string;
    reason: string | null;
    metadata: Record<string, string | number | boolean | null>;
    createdAt?: string;
    idempotencyKey?: string;
  }): TimelineEventPublic {
    if (input.idempotencyKey && this.idempotencyKeys.has(input.idempotencyKey)) {
      const existing = this.events.find((e) => e.idempotencyKey === input.idempotencyKey);
      if (existing) return existing;
    }
    const event: TimelineEventPublic & { idempotencyKey?: string } = {
      id: this.eventSeq++,
      issueId: input.issueId,
      actorType: input.actorType,
      actorLabel: input.actorLabel,
      eventType: input.eventType,
      message: input.message.slice(0, 500),
      reason: input.reason ? input.reason.slice(0, 500) : null,
      metadata: input.metadata,
      createdAt: input.createdAt ?? new Date().toISOString(),
      idempotencyKey: input.idempotencyKey,
    };
    this.events.push(event);
    if (input.idempotencyKey) this.idempotencyKeys.add(input.idempotencyKey);
    return event;
  }

  private getDept(departmentId: string): DepartmentRecord {
    return (
      this.departments.find((d) => d.id === departmentId) ??
      this.departments[this.departments.length - 1]!
    );
  }

  private toSummary(issue: StoredIssue): PublicIssueSummary {
    const dept = this.getDept(issue.departmentId);
    const firstBefore = (this.media.get(issue.id) ?? []).find((m) => m.kind === "before");
    return {
      id: issue.id,
      publicCode: issue.publicCode,
      citySlug: issue.citySlug,
      category: issue.category,
      severity: issue.severity,
      status: issue.status,
      previousStatus: issue.previousStatus,
      title: issue.title,
      lat: issue.lat,
      lng: issue.lng,
      addressLabel: issue.addressLabel,
      wardCode: issue.wardCode,
      departmentId: issue.departmentId,
      departmentName: dept.name,
      departmentIsDemo: dept.isDemo,
      slaDueAt: issue.slaDueAt,
      nextActionAt: issue.nextActionAt,
      escalationLevel: issue.escalationLevel,
      supportCount: issue.supportCount,
      isSample: issue.isSample,
      isDemoTime: issue.isDemoTime,
      thumbnailUrl: firstBefore?.thumbnailUrl ?? null,
      createdAt: issue.createdAt,
      updatedAt: issue.updatedAt,
    };
  }

  private toDetail(issue: StoredIssue, viewerUserId: string | null): PublicIssueDetail {
    const dept = this.getDept(issue.departmentId);
    const summary = this.toSummary(issue);
    const issueMedia: IssueMediaPublic[] = (this.media.get(issue.id) ?? []).map((m) => ({
      id: m.id,
      kind: m.kind,
      url: m.url,
      thumbnailUrl: m.thumbnailUrl,
      mimeType: m.mimeType,
      width: m.width,
      height: m.height,
      createdAt: m.createdAt,
    }));
    const issueEvents = this.events
      .filter((e) => e.issueId === issue.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map(({ idempotencyKey: _, ...rest }) => rest);

    const lastVerEvent = [...issueEvents]
      .reverse()
      .find(
        (e) =>
          e.eventType === "verification_passed" ||
          e.eventType === "verification_failed_reopened" ||
          e.eventType === "verification_unsure"
      );

    return {
      ...summary,
      description: issue.description,
      complaintEn: issue.complaintEn,
      complaintKn: issue.complaintKn,
      complaintLanguage: issue.complaintLanguage,
      resolvedClaimedAt: issue.resolvedClaimedAt,
      verifiedAt: issue.verifiedAt,
      escalationChain: dept.escalationChain,
      media: issueMedia,
      events: issueEvents,
      viewerHasSupported: viewerUserId ? this.supports.has(`${issue.id}:${viewerUserId}`) : false,
      viewerIsOwner: viewerUserId ? this.owners.get(issue.id) === viewerUserId : false,
      lastVerification: lastVerEvent
        ? {
            verdict:
              (lastVerEvent.metadata.verdict as "fixed" | "not_fixed" | "unsure") ?? "unsure",
            confidence: Number(lastVerEvent.metadata.confidence ?? 0.5),
            reason: lastVerEvent.reason ?? lastVerEvent.message,
            sameLocationLikely: Boolean(lastVerEvent.metadata.sameLocationLikely ?? true),
            observedChanges: [],
            needsHumanReview: Boolean(lastVerEvent.metadata.needsHumanReview ?? false),
            createdAt: lastVerEvent.createdAt,
          }
        : null,
    };
  }

  async listDepartments(citySlug?: string): Promise<DepartmentRecord[]> {
    return this.departments.filter((d) => d.isActive && (!citySlug || d.citySlug === citySlug));
  }

  async listDepartmentRoutes(citySlug: string): Promise<DepartmentRouteRecord[]> {
    return this.routes.filter((r) => r.citySlug === citySlug);
  }

  async createDraft(params: {
    ownerId: string;
    lat: number;
    lng: number;
    addressLabel: string | null;
    wardCode: string | null;
    userNote: string | null;
    locale: Language;
  }): Promise<ReportDraftRecord> {
    const now = new Date();
    const draft: ReportDraftRecord = {
      id: randomUUID(),
      ownerId: params.ownerId,
      draftPhotoPath: null,
      draftThumbPath: null,
      imageChecksum: null,
      imageMimeType: null,
      imageByteSize: null,
      imageWidth: null,
      imageHeight: null,
      lat: params.lat,
      lng: params.lng,
      addressLabel: params.addressLabel,
      wardCode: params.wardCode,
      userNote: params.userNote,
      locale: params.locale,
      analysisJson: null,
      analysisModel: null,
      analysisStatus: "pending",
      consumedIssueId: null,
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + 24 * 3600_000).toISOString(),
    };
    this.drafts.set(draft.id, draft);
    return draft;
  }

  async getDraft(draftId: string): Promise<ReportDraftRecord | null> {
    return this.drafts.get(draftId) ?? null;
  }

  async updateDraft(params: {
    draftId: string;
    ownerId: string;
    lat?: number;
    lng?: number;
    addressLabel?: string | null;
    wardCode?: string | null;
    userNote?: string | null;
    locale?: Language;
  }): Promise<ReportDraftRecord> {
    const draft = this.drafts.get(params.draftId);
    if (!draft) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    }
    if (draft.ownerId !== params.ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    const updated: ReportDraftRecord = {
      ...draft,
      lat: params.lat ?? draft.lat,
      lng: params.lng ?? draft.lng,
      addressLabel: params.addressLabel !== undefined ? params.addressLabel : draft.addressLabel,
      wardCode: params.wardCode !== undefined ? params.wardCode : draft.wardCode,
      userNote: params.userNote !== undefined ? params.userNote : draft.userNote,
      locale: params.locale ?? draft.locale,
    };
    this.drafts.set(draft.id, updated);
    return updated;
  }

  async deleteDraft(draftId: string, ownerId: string): Promise<void> {
    const draft = this.drafts.get(draftId);
    if (!draft) return;
    if (draft.ownerId !== ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    this.drafts.delete(draftId);
    if (draft.draftPhotoPath) this.draftFiles.delete(draft.draftPhotoPath);
  }

  async saveDraftUpload(params: {
    draftId: string;
    ownerId: string;
    bytes: Uint8Array;
    thumbBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    width: number;
    height: number;
    checksum: string;
  }): Promise<{ photoPath: string; thumbPath: string }> {
    const draft = this.drafts.get(params.draftId);
    if (!draft) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    }
    if (draft.ownerId !== params.ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    const ext =
      params.mimeType === "image/png" ? "png" : params.mimeType === "image/webp" ? "webp" : "jpg";
    const photoPath = `${params.ownerId}/${params.draftId}/before.${ext}`;
    const thumbPath = `${params.ownerId}/${params.draftId}/before-thumb.${ext}`;
    this.draftFiles.set(photoPath, {
      bytes: new Uint8Array(params.bytes),
      thumbBytes: new Uint8Array(params.thumbBytes),
      mimeType: params.mimeType,
    });
    this.drafts.set(draft.id, {
      ...draft,
      draftPhotoPath: photoPath,
      draftThumbPath: thumbPath,
      imageChecksum: params.checksum,
      imageMimeType: params.mimeType,
      imageByteSize: params.bytes.byteLength,
      imageWidth: params.width,
      imageHeight: params.height,
    });
    return { photoPath, thumbPath };
  }

  async readDraftImage(draft: ReportDraftRecord): Promise<{
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  }> {
    if (!draft.draftPhotoPath) {
      throw new AppError({
        code: "BAD_REQUEST",
        status: 400,
        message: "No photo uploaded for this draft.",
      });
    }
    const stored = this.draftFiles.get(draft.draftPhotoPath);
    if (!stored) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft photo not found." });
    }
    return { bytes: new Uint8Array(stored.bytes), mimeType: stored.mimeType };
  }

  async saveDraftAnalysis(params: {
    draftId: string;
    analysis: PhotoAnalysis | null;
    analysisModel: string | null;
    analysisStatus: ReportDraftRecord["analysisStatus"];
  }): Promise<void> {
    const draft = this.drafts.get(params.draftId);
    if (!draft) return;
    this.drafts.set(draft.id, {
      ...draft,
      analysisJson: params.analysis,
      analysisModel: params.analysisModel,
      analysisStatus: params.analysisStatus,
    });
  }

  async cleanupExpiredDrafts(): Promise<number> {
    const now = Date.now();
    let count = 0;
    for (const [id, draft] of this.drafts.entries()) {
      if (new Date(draft.expiresAt).getTime() <= now) {
        this.drafts.delete(id);
        if (draft.draftPhotoPath) this.draftFiles.delete(draft.draftPhotoPath);
        count++;
      }
    }
    return count;
  }

  async findNearbyIssues(params: {
    lat: number;
    lng: number;
    radiusMeters: number;
    category: IssueCategory;
    limit: number;
  }): Promise<NearbyMatch[]> {
    const matches: NearbyMatch[] = [];
    for (const issue of this.issues.values()) {
      if (issue.category !== params.category) continue;
      if (issue.status === "verified" || issue.status === "rejected") continue;
      const dist = haversineMeters(params.lat, params.lng, issue.lat, issue.lng);
      if (dist <= Math.min(500, Math.max(1, params.radiusMeters))) {
        const firstBefore = (this.media.get(issue.id) ?? []).find((m) => m.kind === "before");
        matches.push({
          id: issue.id,
          publicCode: issue.publicCode,
          category: issue.category,
          status: issue.status,
          severity: issue.severity,
          title: issue.title,
          distanceMeters: Math.round(dist),
          thumbnailUrl: firstBefore?.thumbnailUrl ?? null,
          supportCount: issue.supportCount,
        });
      }
    }
    return matches.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, params.limit);
  }

  async createIssueFromDraft(params: CreateIssueFromDraftParams): Promise<{
    issue: PublicIssueDetail;
    wasDuplicateSubmission: boolean;
  }> {
    for (const existing of this.issues.values()) {
      if (existing.submissionId === params.submissionId || existing.draftId === params.draftId) {
        return { issue: this.toDetail(existing, params.ownerId), wasDuplicateSubmission: true };
      }
    }

    const draft = this.drafts.get(params.draftId);
    if (!draft) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Draft not found." });
    }
    if (draft.ownerId !== params.ownerId) {
      throw new AppError({ code: "FORBIDDEN", status: 403, message: "You do not own this draft." });
    }
    if (new Date(draft.expiresAt).getTime() <= Date.now()) {
      throw new AppError({
        code: "DRAFT_EXPIRED",
        status: 410,
        message: "This draft has expired. Please start a new report.",
      });
    }

    const id = randomUUID();
    const publicCode = `NN-${String(this.seq++).padStart(6, "0")}`;
    const nowIso = new Date().toISOString();

    const stored: StoredIssue = {
      id,
      publicCode,
      submissionId: params.submissionId,
      draftId: params.draftId,
      citySlug: params.citySlug,
      category: params.category,
      severity: params.severity,
      status: "filed",
      previousStatus: null,
      title: params.title,
      description: params.description,
      complaintEn: params.complaintEn,
      complaintKn: params.complaintKn,
      complaintLanguage: params.complaintLanguage,
      lat: draft.lat,
      lng: draft.lng,
      addressLabel: draft.addressLabel,
      wardCode: draft.wardCode,
      departmentId: params.departmentId,
      slaDueAt: params.slaDueAt,
      nextActionAt: params.nextActionAt,
      escalationLevel: 0,
      supportCount: 1,
      isSample: false,
      isDemoTime: params.isDemoTime,
      lastAuthorityActionAt: null,
      agentLockToken: null,
      agentLockUntil: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      resolvedClaimedAt: null,
      verifiedAt: null,
    };

    this.issues.set(id, stored);
    this.owners.set(id, params.ownerId);
    this.supports.add(`${id}:${params.ownerId}`);

    if (draft.draftPhotoPath) {
      const file = this.draftFiles.get(draft.draftPhotoPath);
      if (file) {
        const dataUrl = `data:${file.mimeType};base64,${Buffer.from(file.bytes).toString("base64")}`;
        this.media.set(id, [
          {
            id: randomUUID(),
            issueId: id,
            kind: "before",
            url: dataUrl,
            thumbnailUrl: dataUrl,
            storagePath: draft.draftPhotoPath,
            mimeType: file.mimeType,
            width: draft.imageWidth ?? 800,
            height: draft.imageHeight ?? 600,
            createdAt: nowIso,
            bytes: new Uint8Array(file.bytes),
          },
        ]);
        this.draftFiles.delete(draft.draftPhotoPath);
      }
    }

    this.pushEvent({
      issueId: id,
      actorType: "citizen",
      actorLabel: "Citizen Reporter",
      eventType: "report_filed",
      message: `Report ${publicCode} filed in NagarNudge (not submitted to a government portal).`,
      reason: params.routeReason,
      metadata: { departmentName: params.departmentName, isDemoTime: params.isDemoTime },
      idempotencyKey: `issue:${id}:filed`,
    });

    this.pushEvent({
      issueId: id,
      actorType: "system",
      actorLabel: "NagarNudge Router",
      eventType: "department_routed",
      message: `Routed to ${params.departmentName}.`,
      reason: params.routeReason,
      metadata: { departmentId: params.departmentId },
      idempotencyKey: `issue:${id}:routed`,
    });

    this.pushEvent({
      issueId: id,
      actorType: "system",
      actorLabel: "NagarNudge Scheduler",
      eventType: "deadline_set",
      message: `Response deadline recorded${params.isDemoTime ? " (Demo time)" : ""}.`,
      reason: null,
      metadata: { slaDueAt: params.slaDueAt, isDemoTime: params.isDemoTime },
      idempotencyKey: `issue:${id}:deadline`,
    });

    this.drafts.set(draft.id, { ...draft, consumedIssueId: id });
    return { issue: this.toDetail(stored, params.ownerId), wasDuplicateSubmission: false };
  }

  private filterIssues(filters: IssueListFilters): StoredIssue[] {
    const nowMs = Date.now();
    return [...this.issues.values()].filter((issue) => {
      if (filters.bbox) {
        const [minLng, minLat, maxLng, maxLat] = filters.bbox;
        if (issue.lng < minLng || issue.lng > maxLng || issue.lat < minLat || issue.lat > maxLat) {
          return false;
        }
      }
      if (filters.statuses?.length && !filters.statuses.includes(issue.status)) return false;
      if (filters.categories?.length && !filters.categories.includes(issue.category)) return false;
      if (filters.severities?.length && !filters.severities.includes(issue.severity)) return false;
      if (filters.departmentId && issue.departmentId !== filters.departmentId) return false;
      if (filters.overdueOnly && !isIssueOverdue(issue.slaDueAt, issue.status, nowMs)) return false;
      if (filters.search) {
        const q = filters.search.trim().toLowerCase();
        if (
          !issue.publicCode.toLowerCase().includes(q) &&
          !issue.title.toLowerCase().includes(q) &&
          !(issue.addressLabel ?? "").toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }

  async listIssues(filters: IssueListFilters): Promise<IssueListResult> {
    const filtered = this.filterIssues(filters).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const offset = filters.cursor ? Number.parseInt(filters.cursor, 10) || 0 : 0;
    const slice = filtered.slice(offset, offset + filters.limit);
    const hasMore = offset + filters.limit < filtered.length;
    return {
      items: slice.map((i) => this.toSummary(i)),
      nextCursor: hasMore ? String(offset + filters.limit) : null,
      hasMore,
    };
  }

  async listAuthorityIssues(filters: IssueListFilters): Promise<IssueListResult> {
    const nowMs = Date.now();
    const filtered = this.filterIssues(filters).sort((a, b) => {
      const aOver = isIssueOverdue(a.slaDueAt, a.status, nowMs) ? 0 : 1;
      const bOver = isIssueOverdue(b.slaDueAt, b.status, nowMs) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
      if (sevDiff !== 0) return sevDiff;
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    });
    const offset = filters.cursor ? Number.parseInt(filters.cursor, 10) || 0 : 0;
    const slice = filtered.slice(offset, offset + filters.limit);
    const hasMore = offset + filters.limit < filtered.length;
    return {
      items: slice.map((i) => this.toSummary(i)),
      nextCursor: hasMore ? String(offset + filters.limit) : null,
      hasMore,
    };
  }

  async getIssueByPublicCode(
    publicCode: string,
    viewerUserId: string | null
  ): Promise<PublicIssueDetail | null> {
    const normalized = publicCode.trim().toUpperCase();
    for (const issue of this.issues.values()) {
      if (issue.publicCode.toUpperCase() === normalized) {
        return this.toDetail(issue, viewerUserId);
      }
    }
    return null;
  }

  async getIssueById(
    issueId: string,
    viewerUserId: string | null
  ): Promise<PublicIssueDetail | null> {
    const issue = this.issues.get(issueId);
    return issue ? this.toDetail(issue, viewerUserId) : null;
  }

  async addSupport(
    issueId: string,
    userId: string
  ): Promise<{ supportCount: number; alreadySupported: boolean }> {
    const issue = this.issues.get(issueId);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }
    const key = `${issueId}:${userId}`;
    if (this.supports.has(key)) {
      return { supportCount: issue.supportCount, alreadySupported: true };
    }
    this.supports.add(key);
    issue.supportCount += 1;
    issue.updatedAt = new Date().toISOString();
    if (issue.supportCount === 5 || issue.supportCount === 10 || issue.supportCount === 25) {
      this.pushEvent({
        issueId,
        actorType: "system",
        actorLabel: "NagarNudge",
        eventType: "support_milestone",
        message: `Reached ${issue.supportCount} citizen supports.`,
        reason: null,
        metadata: { supportCount: issue.supportCount },
        idempotencyKey: `issue:${issueId}:milestone:${issue.supportCount}`,
      });
    }
    return { supportCount: issue.supportCount, alreadySupported: false };
  }

  async updateIssueStatusWithEvent(params: {
    issueId: string;
    nextStatus: IssueStatus;
    previousStatus?: IssueStatus | null;
    actorType: TimelineEventPublic["actorType"];
    actorLabel: string;
    eventType: EventType;
    message: string;
    reason?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
    idempotencyKey?: string;
    nextActionAt?: string | null;
    updateAuthorityActionTime?: boolean;
  }): Promise<PublicIssueDetail> {
    const issue = this.issues.get(params.issueId);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }
    const nowIso = new Date().toISOString();
    issue.status = params.nextStatus;
    if (params.previousStatus !== undefined) {
      issue.previousStatus = params.previousStatus;
    }
    if (params.nextActionAt !== undefined) {
      issue.nextActionAt = params.nextActionAt;
    }
    if (params.updateAuthorityActionTime) {
      issue.lastAuthorityActionAt = nowIso;
    }
    issue.updatedAt = nowIso;
    this.pushEvent({
      issueId: issue.id,
      actorType: params.actorType,
      actorLabel: params.actorLabel,
      eventType: params.eventType,
      message: params.message,
      reason: params.reason ?? null,
      metadata: params.metadata ?? {},
      idempotencyKey: params.idempotencyKey,
    });
    return this.toDetail(issue, null);
  }

  async attachAfterMediaAndMarkResolved(params: {
    issueId: string;
    bytes: Uint8Array;
    thumbBytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
    width: number;
    height: number;
    note: string;
    actorLabel: string;
  }): Promise<PublicIssueDetail> {
    const issue = this.issues.get(params.issueId);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }
    assertTransition(issue.status, "resolved_claimed", "authority");
    const nowIso = new Date().toISOString();
    const dataUrl = `data:${params.mimeType};base64,${Buffer.from(params.bytes).toString("base64")}`;
    const existingMedia = this.media.get(issue.id) ?? [];
    existingMedia.push({
      id: randomUUID(),
      issueId: issue.id,
      kind: "after",
      url: dataUrl,
      thumbnailUrl: dataUrl,
      storagePath: `after/${issue.id}/${Date.now()}.jpg`,
      mimeType: params.mimeType,
      width: params.width,
      height: params.height,
      createdAt: nowIso,
      bytes: new Uint8Array(params.bytes),
    });
    this.media.set(issue.id, existingMedia);

    issue.status = "resolved_claimed";
    issue.resolvedClaimedAt = nowIso;
    issue.nextActionAt = null;
    issue.lastAuthorityActionAt = nowIso;
    issue.updatedAt = nowIso;

    this.pushEvent({
      issueId: issue.id,
      actorType: "authority",
      actorLabel: params.actorLabel,
      eventType: "resolution_claimed",
      message: "Resolution claimed with after-photo evidence (awaiting verification).",
      reason: params.note || null,
      metadata: { hasAfterPhoto: true },
    });

    return this.toDetail(issue, null);
  }

  async getIssueMediaBytes(
    issueId: string,
    kind: "before" | "after"
  ): Promise<{
    bytes: Uint8Array;
    mimeType: "image/jpeg" | "image/png" | "image/webp";
  } | null> {
    const list = (this.media.get(issueId) ?? []).filter((m) => m.kind === kind);
    const target = list[list.length - 1];
    if (!target || !target.bytes) return null;
    return {
      bytes: new Uint8Array(target.bytes),
      mimeType: target.mimeType as "image/jpeg" | "image/png" | "image/webp",
    };
  }

  async recordVerificationResult(params: {
    issueId: string;
    result: FixVerification;
    nextStatus: IssueStatus;
    eventType: EventType;
    message: string;
    idempotencyKey: string;
    nextActionAt: string | null;
  }): Promise<PublicIssueDetail> {
    const issue = this.issues.get(params.issueId);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }
    issue.status = params.nextStatus;
    issue.nextActionAt = params.nextActionAt;
    issue.updatedAt = new Date().toISOString();
    this.pushEvent({
      issueId: issue.id,
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: params.eventType,
      message: params.message,
      reason: params.result.reason,
      metadata: {
        verdict: params.result.verdict,
        confidence: params.result.confidence,
        sameLocationLikely: params.result.sameLocationLikely,
        needsHumanReview: params.result.needsHumanReview,
      },
      idempotencyKey: params.idempotencyKey,
    });
    return this.toDetail(issue, null);
  }

  async citizenConfirmFix(params: {
    issueId: string;
    userId: string;
    note?: string;
  }): Promise<PublicIssueDetail> {
    const issue = this.issues.get(params.issueId);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }
    assertTransition(issue.status, "verified", "citizen");
    const nowIso = new Date().toISOString();
    issue.status = "verified";
    issue.verifiedAt = nowIso;
    issue.nextActionAt = null;
    issue.updatedAt = nowIso;
    this.pushEvent({
      issueId: issue.id,
      actorType: "citizen",
      actorLabel: "Citizen Reporter",
      eventType: "citizen_confirmed_fix",
      message: "Citizen confirmed the fix — issue marked verified.",
      reason: params.note?.trim() || null,
      metadata: {},
    });
    return this.toDetail(issue, params.userId);
  }

  async citizenDisputeFix(params: {
    issueId: string;
    userId: string;
    reason: string;
    nextActionAt: string;
  }): Promise<PublicIssueDetail> {
    const issue = this.issues.get(params.issueId);
    if (!issue) {
      throw new AppError({ code: "NOT_FOUND", status: 404, message: "Issue not found." });
    }
    assertTransition(issue.status, "reopened", "citizen");
    issue.status = "reopened";
    issue.nextActionAt = params.nextActionAt;
    issue.updatedAt = new Date().toISOString();
    this.pushEvent({
      issueId: issue.id,
      actorType: "citizen",
      actorLabel: "Citizen Reporter",
      eventType: "citizen_disputed_fix",
      message: "Citizen disputed the claimed resolution — issue reopened.",
      reason: params.reason,
      metadata: {},
    });
    return this.toDetail(issue, params.userId);
  }

  async claimDueIssues(
    limit: number,
    lockTtlSeconds: number,
    lockToken: string
  ): Promise<ClaimedIssue[]> {
    const now = Date.now();
    const eligible = [...this.issues.values()]
      .filter((i) => {
        if (!["filed", "acknowledged", "in_progress", "escalated", "reopened"].includes(i.status)) {
          return false;
        }
        if (!i.nextActionAt || new Date(i.nextActionAt).getTime() > now) return false;
        if (i.agentLockUntil && new Date(i.agentLockUntil).getTime() >= now) return false;
        return true;
      })
      .sort((a, b) => {
        const tDiff = new Date(a.nextActionAt!).getTime() - new Date(b.nextActionAt!).getTime();
        if (tDiff !== 0) return tDiff;
        const sDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
        if (sDiff !== 0) return sDiff;
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      })
      .slice(0, Math.min(10, Math.max(1, limit)));

    const lockUntil = new Date(now + lockTtlSeconds * 1000).toISOString();
    return eligible.map((i) => {
      i.agentLockToken = lockToken;
      i.agentLockUntil = lockUntil;
      const dept = this.getDept(i.departmentId);
      return {
        id: i.id,
        publicCode: i.publicCode,
        category: i.category,
        severity: i.severity,
        status: i.status,
        previousStatus: i.previousStatus,
        title: i.title,
        lat: i.lat,
        lng: i.lng,
        departmentId: i.departmentId,
        departmentName: dept.name,
        escalationChain: dept.escalationChain,
        slaDueAt: i.slaDueAt,
        nextActionAt: i.nextActionAt,
        escalationLevel: i.escalationLevel,
        supportCount: i.supportCount,
        isDemoTime: i.isDemoTime,
        lastAuthorityActionAt: i.lastAuthorityActionAt,
        createdAt: i.createdAt,
      };
    });
  }

  async releaseIssueLock(issueId: string, lockToken: string): Promise<void> {
    const issue = this.issues.get(issueId);
    if (issue && issue.agentLockToken === lockToken) {
      issue.agentLockToken = null;
      issue.agentLockUntil = null;
    }
  }

  async getRecentEvents(issueId: string, limit: number): Promise<TimelineEventPublic[]> {
    return this.events
      .filter((e) => e.issueId === issueId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit)
      .map(({ idempotencyKey: _, ...rest }) => rest);
  }

  async commitAgentAction(params: {
    issueId: string;
    lockToken: string;
    nextStatus?: IssueStatus;
    previousStatus?: IssueStatus | null;
    escalationLevel: number;
    nextActionAt: string | null;
    eventType: EventType;
    message: string;
    reason: string;
    metadata: Record<string, string | number | boolean | null>;
    idempotencyKey: string;
  }): Promise<{ committed: boolean; duplicate: boolean }> {
    if (this.idempotencyKeys.has(params.idempotencyKey)) {
      await this.releaseIssueLock(params.issueId, params.lockToken);
      return { committed: false, duplicate: true };
    }
    const issue = this.issues.get(params.issueId);
    if (!issue) return { committed: false, duplicate: false };
    if (params.nextStatus) issue.status = params.nextStatus;
    if (params.previousStatus !== undefined) issue.previousStatus = params.previousStatus;
    issue.escalationLevel = Math.min(3, Math.max(0, params.escalationLevel));
    issue.nextActionAt = params.nextActionAt;
    issue.updatedAt = new Date().toISOString();
    issue.agentLockToken = null;
    issue.agentLockUntil = null;

    this.pushEvent({
      issueId: issue.id,
      actorType: "agent",
      actorLabel: "NagarNudge Agent",
      eventType: params.eventType,
      message: params.message,
      reason: params.reason,
      metadata: params.metadata,
      idempotencyKey: params.idempotencyKey,
    });

    return { committed: true, duplicate: false };
  }

  async createAgentRun(triggerType: "cron" | "manual"): Promise<AgentRunSummary> {
    const run: AgentRunSummary = {
      id: randomUUID(),
      triggerType,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      processedCount: 0,
      successCount: 0,
      skippedCount: 0,
      failureCount: 0,
      status: "running",
      summary: "Run in progress.",
    };
    this.agentRuns.unshift(run);
    return run;
  }

  async finishAgentRun(run: AgentRunSummary): Promise<AgentRunSummary> {
    const idx = this.agentRuns.findIndex((r) => r.id === run.id);
    if (idx >= 0) this.agentRuns[idx] = run;
    return run;
  }

  async getLatestAgentRun(): Promise<AgentRunSummary | null> {
    return this.agentRuns[0] ?? null;
  }

  async getImpactMetrics(): Promise<ImpactMetrics> {
    const all = [...this.issues.values()];
    const nowMs = Date.now();
    const catMap = new Map<IssueCategory, number>();
    const deptMap = new Map<string, { count: number; isDemo: boolean }>();
    const escMap = new Map<number, number>([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
    const ackHours: number[] = [];
    const verifyHours: number[] = [];

    for (const issue of all) {
      catMap.set(issue.category, (catMap.get(issue.category) ?? 0) + 1);
      const dept = this.getDept(issue.departmentId);
      const current = deptMap.get(dept.name) ?? { count: 0, isDemo: dept.isDemo };
      deptMap.set(dept.name, { count: current.count + 1, isDemo: dept.isDemo });
      escMap.set(issue.escalationLevel, (escMap.get(issue.escalationLevel) ?? 0) + 1);

      const createdMs = new Date(issue.createdAt).getTime();
      const ackEvent = this.events.find(
        (e) => e.issueId === issue.id && e.eventType === "authority_acknowledged"
      );
      if (ackEvent) {
        ackHours.push((new Date(ackEvent.createdAt).getTime() - createdMs) / 3600_000);
      }
      if (issue.verifiedAt) {
        verifyHours.push((new Date(issue.verifiedAt).getTime() - createdMs) / 3600_000);
      }
    }

    return {
      totalReports: all.length,
      sampleReports: all.filter((i) => i.isSample).length,
      openReports: all.filter((i) => !["verified", "rejected"].includes(i.status)).length,
      overdueReports: all.filter((i) => isIssueOverdue(i.slaDueAt, i.status, nowMs)).length,
      resolvedClaimed: all.filter((i) => i.status === "resolved_claimed").length,
      verifiedReports: all.filter((i) => i.status === "verified").length,
      reopenedReports: all.filter((i) => i.status === "reopened").length,
      rejectedReports: all.filter((i) => i.status === "rejected").length,
      medianHoursToAcknowledge: median(ackHours),
      medianHoursToVerify: median(verifyHours),
      byCategory: [...catMap.entries()]
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      byDepartment: [...deptMap.entries()]
        .map(([departmentName, v]) => ({ departmentName, count: v.count, isDemo: v.isDemo }))
        .sort((a, b) => b.count - a.count),
      byEscalationLevel: [0, 1, 2, 3].map((level) => ({ level, count: escMap.get(level) ?? 0 })),
    };
  }

  async consumeRateLimit(params: {
    keyHash: string;
    routeKey: string;
    windowSeconds: number;
    limit: number;
  }): Promise<boolean> {
    const bucket = Math.floor(Date.now() / (params.windowSeconds * 1000));
    const key = `${params.keyHash}:${params.routeKey}:${bucket}`;
    const next = (this.rateLimits.get(key) ?? 0) + 1;
    this.rateLimits.set(key, next);
    return next <= params.limit;
  }

  async resetDemoData(): Promise<void> {
    this.seed();
  }
}

declare global {
  var __nagarNudgeMemoryStore: MemoryStore | undefined;
}

export function getMemoryStore(): MemoryStore {
  if (!globalThis.__nagarNudgeMemoryStore) {
    globalThis.__nagarNudgeMemoryStore = new MemoryStore();
  }
  return globalThis.__nagarNudgeMemoryStore;
}
