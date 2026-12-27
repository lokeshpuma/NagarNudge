import { notFound } from "next/navigation";
import { getOptionalCitizenUserId } from "@/lib/auth/citizen";
import { getStore } from "@/lib/storage/store";
import { IssueDetailView } from "@/components/issue/issue-detail-view";

export const dynamic = "force-dynamic";

export default async function IssueDetailPage({
  params,
}: {
  params: Promise<{ publicCode: string }>;
}) {
  const { publicCode } = await params;
  const viewerUserId = await getOptionalCitizenUserId();
  const store = getStore();
  const issue = await store.getIssueByPublicCode(publicCode, viewerUserId);

  if (!issue) {
    notFound();
  }

  return <IssueDetailView initialIssue={issue} />;
}
