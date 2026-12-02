# ClipPilot AI — Firestore Security Specification

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document in `/users/{userId}`, `/projects/{projectId}`, `/clips/{clipId}`, `/jobs/{jobId}`, and `/exports/{exportId}` belongs to a single verified Firebase user (`request.auth.uid`) and cannot be read, listed, updated, or deleted by any other user.
2. **Referential Integrity (Master Gate)**: A `Clip` or `Job` cannot be created unless its parent `/projects/{projectId}` document already exists and has `userId == request.auth.uid`. An `Export` cannot be created unless both its parent `/projects/{projectId}` and `/clips/{clipId}` exist and are owned by `request.auth.uid`.
3. **Immutability**: `uid`, `projectId`, `clipId`, `jobId`, `exportId`, `userId`, `originalFileName`, `originalVideoUrl`, `storagePath`, `storageProvider`, `fileSize`, `sourceType`, `youtubeUrl`, `youtubeVideoId`, `youtubeTitle`, `youtubeChannelName`, `youtubeThumbnailUrl`, `authorizedSourceType`, `authorizedSourceLabel`, and `createdAt` cannot be modified after creation.
4. **Server Timestamps**: `createdAt` and `updatedAt` must equal `request.time`.
5. **Email Verification**: All mutations and PII reads require `request.auth.token.email_verified == true`.
6. **Strict Schema Enforcement**: Every write enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, and `affectedKeys().hasOnly(...)` on update, with strict string size, array size (`generatedClipIds <= 100` valid IDs), and regex ID checks (`^[a-zA-Z0-9_\-]+$`).
7. **Account Deletion**: Users may delete only their own `/users/{userId}` document and their own project/clip/job/export records.

## 2. The "Dirty Dozen" Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated project creation**: `auth: null` writing to `/projects/proj_1`.
2. **Cross-tenant project spoof**: User A (`uid: "userA"`) creating `/projects/proj_1` with `userId: "userB"`.
3. **Unverified email write**: Authenticated user with `email_verified: false` creating `/projects/proj_1`.
4. **Shadow field injection**: Creating `/projects/proj_1` with an extra undeclared field `isAdmin: true` or `freeCredits: 9999`.
5. **ID poisoning (path traversal / huge ID)**: Creating `/projects/proj..bad` or a 200-char ID.
6. **Client-forged timestamp**: Creating `/projects/proj_1` with `createdAt` set to a past client date instead of `request.time`.
7. **Orphaned clip/export creation**: Creating `/clips/clip_1` referencing a non-existent `projectId: "missing_proj"`.
8. **Cross-tenant clip hijacking**: User A creating `/clips/clip_1` or `/exports/exp_1` referencing User B's existing `projectId`.
9. **Immutable field mutation**: Updating `/projects/proj_1` to change `userId`, `storagePath`, or `createdAt`.
10. **Terminal state bypass**: Updating a `/jobs/job_1` or `/exports/exp_1` document whose existing `status` is `'Completed'` or `'Cancelled'`.
11. **PII leak / cross-user profile read**: User A attempting `get` or `list` on `/users/userB`.
12. **Blanket query scraping**: Running `list` on `/projects`, `/clips`, `/jobs`, or `/exports` without `where('userId', '==', auth.uid)`.
