import { Type, type Schema } from "@google/genai";
import { ISSUE_CATEGORIES, SEVERITIES } from "@/lib/domain/types";

export const photoAnalysisResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isCivicIssue: { type: Type.BOOLEAN },
    rejectionReason: { type: Type.STRING, nullable: true },
    category: { type: Type.STRING, enum: [...ISSUE_CATEGORIES] },
    severity: { type: Type.STRING, enum: [...SEVERITIES] },
    confidence: { type: Type.NUMBER },
    title: { type: Type.STRING },
    description: { type: Type.STRING },
    visibleHazards: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    containsFacesOrPlates: { type: Type.BOOLEAN },
    needsHumanReview: { type: Type.BOOLEAN },
  },
  required: [
    "isCivicIssue",
    "rejectionReason",
    "category",
    "severity",
    "confidence",
    "title",
    "description",
    "visibleHazards",
    "containsFacesOrPlates",
    "needsHumanReview",
  ],
};

export const followUpResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    action: { type: Type.STRING, enum: ["wait", "remind", "escalate"] },
    reason: { type: Type.STRING },
    proposedMessage: { type: Type.STRING },
    suggestedNextCheckMinutes: { type: Type.INTEGER },
  },
  required: ["action", "reason", "proposedMessage", "suggestedNextCheckMinutes"],
};

export const fixVerificationResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    verdict: { type: Type.STRING, enum: ["fixed", "not_fixed", "unsure"] },
    confidence: { type: Type.NUMBER },
    sameLocationLikely: { type: Type.BOOLEAN },
    observedChanges: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    reason: { type: Type.STRING },
    needsHumanReview: { type: Type.BOOLEAN },
  },
  required: [
    "verdict",
    "confidence",
    "sameLocationLikely",
    "observedChanges",
    "reason",
    "needsHumanReview",
  ],
};

export const translationResponseSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    complaintKn: { type: Type.STRING },
  },
  required: ["complaintKn"],
};
