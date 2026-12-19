// Linear's side of the sending (BoardClient, ../submit.ts): files, issues and attachments through
// its GraphQL API. The local issue's id is also Linear's issue id: Linear refuses a second issue
// with the same id, so a retry after an unclear outcome can never create a twin.
import { i18n } from '#i18n';
import type { BoardClient, CreatedIssue } from '../submit.ts';
import type { Member } from '../mentions.ts';
import type { readConfiguration } from '../configuration.ts';
import { gql, LinearError } from './api.ts';

/** Where and how issues are created: the session's settings (readConfiguration), with its team. */
export type Destination = Partial<ReturnType<typeof readConfiguration>> & {
  teamId: string;
  /** The session's parent issue on the board: the comments become its sub-issues. */
  parentId?: string;
  /** The team's members: their "@username" becomes a mention (UC-80). */
  members?: Member[];
};

export function linearClient(
  token: string,
  fetchImpl: typeof fetch = fetch,
): BoardClient<Destination> {
  const ask = <T>(query: string, variables: Record<string, unknown>) =>
    gql<T>(token, query, variables, fetchImpl);

  /** Puts a file (a screenshot, the trail) in Linear's storage; returns its URL. */
  async function upload(file: Blob, name: string) {
    const d = await ask<{
      fileUpload: {
        success: boolean;
        uploadFile?: {
          uploadUrl: string;
          assetUrl: string;
          headers: { key: string; value: string }[];
        };
      };
    }>(
      `mutation($contentType: String!, $filename: String!, $size: Int!) {
        fileUpload(contentType: $contentType, filename: $filename, size: $size) {
          success uploadFile { uploadUrl assetUrl headers { key value } }
        }
      }`,
      { contentType: file.type || 'image/png', filename: name, size: file.size },
    );
    const target = d.fileUpload.uploadFile;
    if (!d.fileUpload.success || !target)
      throw new LinearError(i18n.t('send.uploadRefused'), 'rejected');
    const headers = new Headers({
      'Content-Type': file.type || 'image/png',
      'Cache-Control': 'public, max-age=31536000',
    });
    target.headers.forEach(({ key, value }) => headers.set(key, value));
    let res: Response;
    try {
      res = await fetchImpl(target.uploadUrl, { method: 'PUT', headers, body: file });
    } catch (e) {
      throw new LinearError(i18n.t('send.uploadFailed', [(e as Error).message]), 'network');
    }
    if (!res.ok) throw new LinearError(i18n.t('send.uploadHttp', [res.status]), 'rejected');
    return target.assetUrl;
  }

  async function createIssue(
    issue: { id: string; title: string },
    description: string,
    to: Destination,
    asParent = false,
  ): Promise<CreatedIssue> {
    // A parent is a folder for the review, not a problem: no priority or labels of the comments.
    const input = asParent
      ? { teamId: to.teamId, projectId: to.projectId }
      : {
          teamId: to.teamId,
          projectId: to.projectId,
          priority: to.priority || undefined,
          labelIds: to.labelIds?.length ? to.labelIds : undefined,
          assigneeId: to.assigneeId,
          stateId: to.stateId,
          cycleId: to.cycleId,
          estimate: to.estimate,
          dueDate: to.dueDate,
          projectMilestoneId: to.milestoneId,
          parentId: to.parentId,
        };
    let d: { issueCreate: { success: boolean; issue?: CreatedIssue } };
    try {
      d = await ask(
        `mutation($input: IssueCreateInput!) {
          issueCreate(input: $input) { success issue { id identifier url } }
        }`,
        { input: { id: issue.id, title: issue.title, description, ...input } },
      );
    } catch (e) {
      // The same id was created before: an earlier attempt got through.
      const err = e as LinearError;
      if (err.kind === 'rejected' && /already exists/i.test(err.message))
        throw new LinearError(err.message, 'exists');
      throw e;
    }
    if (!d.issueCreate.success || !d.issueCreate.issue) {
      throw new LinearError(i18n.t('send.notCreated'), 'rejected');
    }
    return d.issueCreate.issue;
  }

  async function findIssue(id: string) {
    try {
      const d = await ask<{ issue: (CreatedIssue & { title: string }) | null }>(
        'query($id: String!) { issue(id: $id) { id identifier url title } }',
        { id },
      );
      return d.issue;
    } catch (e) {
      const err = e as LinearError;
      if (err.kind === 'rejected' && /not found/i.test(err.message)) return null;
      throw e;
    }
  }

  async function renameIssue(id: string, title: string) {
    await ask(
      'mutation($id: String!, $title: String!) { issueUpdate(id: $id, input: { title: $title }) { success } }',
      { id, title },
    );
  }

  async function attach(issueId: string, url: string, title: string, subtitle: string) {
    const d = await ask<{ attachmentCreate?: { success: boolean } }>(
      `mutation($input: AttachmentCreateInput!) { attachmentCreate(input: $input) { success } }`,
      { input: { issueId, url, title, subtitle } },
    );
    if (!d.attachmentCreate?.success) throw new Error(i18n.t('send.notAttached'));
  }

  return { upload, createIssue, findIssue, renameIssue, attach };
}
