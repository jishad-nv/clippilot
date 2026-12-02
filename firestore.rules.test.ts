import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const rulesContent = fs.readFileSync('firestore.rules', 'utf-8');

test('Dirty Dozen and Phase 3 structural guards are present in firestore.rules', () => {
  // 1. Global safety net catch-all
  assert.match(rulesContent, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);

  // 2. Email verification requirement enforced in isVerified()
  assert.match(rulesContent, /request\.auth\.token\.email_verified == true/);

  // 3. PII isolation on /users/{userId}: list disabled, get & owner delete restricted to owner
  assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*?allow list:\s*if false;/);
  assert.match(rulesContent, /match \/users\/\{userId\}[\s\S]*?allow delete:\s*if isValidId\(userId\) && isOwner\(userId\);/);

  // 4. Secure list queries enforce resource.data.userId == request.auth.uid (projects, clips, jobs, exports)
  const listMatches = rulesContent.match(/allow list: if isVerified\(\) && resource\.data\.userId == request\.auth\.uid;/g);
  assert.equal(listMatches?.length, 4);

  // 5. Path variable ID poisoning guard
  assert.match(rulesContent, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 6. Server timestamp enforcement
  assert.match(rulesContent, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesContent, /incoming\(\)\.updatedAt == request\.time/);

  // 7. Master Gate relational checks for clips, jobs, and exports
  assert.match(rulesContent, /exists\(\/databases\/\$\(database\)\/documents\/projects\/\$\(incoming\(\)\.projectId\)\)/);
  assert.match(rulesContent, /exists\(\/databases\/\$\(database\)\/documents\/clips\/\$\(incoming\(\)\.clipId\)\)/);

  // 8. Immutable fields locked on projects and terminal state locking on jobs/exports
  assert.match(rulesContent, /incoming\(\)\.storagePath == existing\(\)\.storagePath/);
  assert.match(rulesContent, /!\(existing\(\)\.status in \['Completed', 'completed', 'Cancelled', 'cancelled'\]\)/);
  assert.match(rulesContent, /!\(existing\(\)\.status in \['Completed'\]\)/);

  // 9. YouTube import provenance validation and generatedClipIds Pillar 5 array guard
  assert.match(rulesContent, /data\.sourceType in \['file_upload', 'youtube_import'\]/);
  assert.match(rulesContent, /data\.authorizedSourceType in \['owner_file_upload', 'cloud_storage_url'\]/);
  assert.match(rulesContent, /data\.generatedClipIds is list && data\.generatedClipIds\.size\(\) <= 100/);
});

