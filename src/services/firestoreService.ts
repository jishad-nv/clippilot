import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  BackendJobSnapshot,
  ExportJobSnapshot,
  JobStatus,
  ProcessingJob,
  ProjectConfigInput,
  ProjectStatus,
  UserPreferences,
  UserProfile,
  VideoClip,
  VideoProject,
} from '../types/models';

function timestampToMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'object' && value !== null && 'toMillis' in value) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
  }
  return 0;
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}): Promise<UserProfile | null> {
  const path = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const payload = {
      uid: user.uid,
      name: (user.displayName || user.email?.split('@')[0] || 'Creator').slice(0, 120),
      email: (user.email || '').slice(0, 254),
      profileImage: (user.photoURL || '').slice(0, 1000),
      createdAt: serverTimestamp(),
    };
    await setDoc(userRef, payload);
    const createdSnap = await getDoc(userRef);
    return createdSnap.exists() ? (createdSnap.data() as UserProfile) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileDoc(
  uid: string,
  updates: { name: string; profileImage: string }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      name: updates.name.trim().slice(0, 120),
      profileImage: updates.profileImage.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserPreferencesDoc(
  uid: string,
  preferences: UserPreferences
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferences,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function omitUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      (out as Record<string, unknown>)[key] = value;
    }
  }
  return out;
}

export async function createProjectDoc(
  project: Omit<VideoProject, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `projects/${project.projectId}`;
  try {
    await setDoc(doc(db, 'projects', project.projectId), {
      ...omitUndefined(project as Record<string, unknown>),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProjectDoc(
  projectId: string,
  updates: Partial<ProjectConfigInput> & {
    projectStatus?: ProjectStatus;
    audioUrl?: string;
    transcriptUrl?: string;
    thumbnailUrl?: string;
    detectedLanguage?: string;
    videoWidth?: number;
    videoHeight?: number;
    videoFps?: number;
    hasAudio?: boolean;
    duration?: number;
    generatedClipIds?: string[];
  }
): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await updateDoc(doc(db, 'projects', projectId), {
      ...omitUndefined(updates as Record<string, unknown>),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProjectDoc(projectId: string): Promise<void> {
  const path = `projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteProjectCascadeFirestore(uid: string, projectId: string): Promise<void> {
  try {
    const [clipsSnap, jobsSnap, exportsSnap] = await Promise.all([
      getDocs(query(collection(db, 'clips'), where('userId', '==', uid), where('projectId', '==', projectId))),
      getDocs(query(collection(db, 'jobs'), where('userId', '==', uid), where('projectId', '==', projectId))),
      getDocs(query(collection(db, 'exports'), where('userId', '==', uid), where('projectId', '==', projectId))),
    ]);

    await Promise.all([
      ...exportsSnap.docs.map((d) => deleteDoc(d.ref)),
      ...clipsSnap.docs.map((d) => deleteDoc(d.ref)),
      ...jobsSnap.docs.map((d) => deleteDoc(d.ref)),
    ]);

    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
  }
}

export async function deleteAllUserFirestoreData(uid: string): Promise<void> {
  try {
    const [exportsSnap, clipsSnap, jobsSnap, projectsSnap] = await Promise.all([
      getDocs(query(collection(db, 'exports'), where('userId', '==', uid))),
      getDocs(query(collection(db, 'clips'), where('userId', '==', uid))),
      getDocs(query(collection(db, 'jobs'), where('userId', '==', uid))),
      getDocs(query(collection(db, 'projects'), where('userId', '==', uid))),
    ]);

    await Promise.all([
      ...exportsSnap.docs.map((d) => deleteDoc(d.ref)),
      ...clipsSnap.docs.map((d) => deleteDoc(d.ref)),
      ...jobsSnap.docs.map((d) => deleteDoc(d.ref)),
    ]);
    await Promise.all(projectsSnap.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}

export async function createClipDoc(
  clip: Omit<VideoClip, 'createdAt'>
): Promise<void> {
  const path = `clips/${clip.clipId}`;
  try {
    await setDoc(doc(db, 'clips', clip.clipId), {
      ...clip,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateClipDoc(
  clipId: string,
  updates: Partial<Omit<VideoClip, 'clipId' | 'projectId' | 'userId' | 'score' | 'createdAt'>>
): Promise<void> {
  const path = `clips/${clipId}`;
  try {
    await updateDoc(doc(db, 'clips', clipId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteClipDoc(clipId: string): Promise<void> {
  const path = `clips/${clipId}`;
  try {
    await deleteDoc(doc(db, 'clips', clipId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createJobDoc(
  job: Omit<ProcessingJob, 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `jobs/${job.jobId}`;
  try {
    await setDoc(doc(db, 'jobs', job.jobId), {
      ...job,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateJobDoc(
  jobId: string,
  updates: Partial<{
    status: JobStatus;
    progress: number;
    errorMessage: string;
    stageMessage: string;
    processingMode: 'local_async_worker' | 'cloud_tasks';
    geminiModel: string;
    attemptCount: number;
    clipsGeneratedCount: number;
  }>
): Promise<void> {
  const path = `jobs/${jobId}`;
  try {
    await updateDoc(doc(db, 'jobs', jobId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelJobDoc(jobId: string, reason: string): Promise<void> {
  const path = `jobs/${jobId}`;
  try {
    await updateDoc(doc(db, 'jobs', jobId), {
      status: 'Cancelled',
      errorMessage: reason.slice(0, 1000),
      stageMessage: 'Job cancelled by user.',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertExportSnapshotDoc(snapshot: ExportJobSnapshot): Promise<void> {
  const path = `exports/${snapshot.exportId}`;
  try {
    const refDoc = doc(db, 'exports', snapshot.exportId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        exportId: snapshot.exportId,
        projectId: snapshot.projectId,
        clipId: snapshot.clipId,
        userId: snapshot.userId,
        clipTitle: snapshot.clipTitle.slice(0, 160),
        preset: snapshot.preset,
        quality: snapshot.quality,
        captionsEnabled: snapshot.captionsEnabled,
        captionStyle: snapshot.captionStyle,
        aspectRatio: snapshot.aspectRatio,
        width: snapshot.width,
        height: snapshot.height,
        fps: snapshot.fps,
        crf: snapshot.crf,
        status: 'Queued',
        progress: 0,
        stageMessage: snapshot.stageMessage.slice(0, 500),
        errorMessage: '',
        videoUrl: '',
        subtitleSrtUrl: '',
        subtitleVttUrl: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const existingData = snap.exists() ? (snap.data() as { status?: string }) : null;
    if (existingData?.status === 'Completed') return;

    await updateDoc(refDoc, {
      status: snapshot.status,
      progress: snapshot.progress,
      stageMessage: (snapshot.stageMessage || '').slice(0, 500),
      errorMessage: (snapshot.errorMessage || '').slice(0, 1000),
      videoUrl: (snapshot.videoUrl || '').slice(0, 2048),
      subtitleSrtUrl: (snapshot.subtitleSrtUrl || '').slice(0, 2048),
      subtitleVttUrl: (snapshot.subtitleVttUrl || '').slice(0, 2048),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Export tracking also runs directly from backend /api/exports polling; fail silently if parent doc removed
  }
}

export async function reconcileBackendJobToFirestore(params: {
  snapshot: BackendJobSnapshot;
  existingProjects: VideoProject[];
  existingClips: VideoClip[];
  existingJobs: ProcessingJob[];
}): Promise<void> {
  const { snapshot, existingProjects, existingClips, existingJobs } = params;
  const project = existingProjects.find((p) => p.projectId === snapshot.projectId);
  if (!project) return;

  const existingJob = existingJobs.find((j) => j.jobId === snapshot.jobId);
  const jobIsTerminalInFirestore =
    existingJob &&
    (existingJob.status === 'Completed' ||
      existingJob.status === 'completed' ||
      existingJob.status === 'Cancelled' ||
      existingJob.status === 'cancelled');

  if (!existingJob) {
    await createJobDoc({
      jobId: snapshot.jobId,
      projectId: snapshot.projectId,
      userId: snapshot.userId,
      status: 'Queued',
      progress: 0,
      errorMessage: '',
      stageMessage: snapshot.stageMessage.slice(0, 500),
      processingMode: snapshot.processingMode,
      geminiModel: snapshot.geminiModel,
      attemptCount: snapshot.attemptCount,
      clipsGeneratedCount: snapshot.clipsGeneratedCount,
    });
  }

  if (!jobIsTerminalInFirestore) {
    const needsJobUpdate =
      !existingJob ||
      existingJob.status !== snapshot.status ||
      existingJob.progress !== snapshot.progress ||
      existingJob.stageMessage !== snapshot.stageMessage ||
      existingJob.errorMessage !== snapshot.errorMessage ||
      existingJob.clipsGeneratedCount !== snapshot.clipsGeneratedCount;

    if (needsJobUpdate) {
      await updateJobDoc(snapshot.jobId, {
        status: snapshot.status,
        progress: snapshot.progress,
        errorMessage: (snapshot.errorMessage || '').slice(0, 1000),
        stageMessage: (snapshot.stageMessage || '').slice(0, 500),
        processingMode: snapshot.processingMode,
        geminiModel: snapshot.geminiModel,
        attemptCount: snapshot.attemptCount,
        clipsGeneratedCount: snapshot.clipsGeneratedCount,
      });
    }
  }

  // Create/sync generated clips if completed
  if (snapshot.status === 'Completed' && Array.isArray(snapshot.clips)) {
    for (const clip of snapshot.clips) {
      const existingClip = existingClips.find((c) => c.clipId === clip.clipId);
      if (!existingClip) {
        await createClipDoc({
          clipId: clip.clipId,
          projectId: clip.projectId,
          userId: clip.userId,
          startTime: clip.startTime,
          endTime: clip.endTime,
          originalStartTime: clip.originalStartTime ?? clip.startTime,
          originalEndTime: clip.originalEndTime ?? clip.endTime,
          title: clip.title.slice(0, 160),
          description: clip.description.slice(0, 1000),
          score: clip.score,
          hook: clip.hook.slice(0, 400),
          reason: clip.reason.slice(0, 1000),
          category: clip.category.slice(0, 80),
          confidence: clip.confidence,
          ...(clip.suggestedTitles ? { suggestedTitles: clip.suggestedTitles.slice(0, 5) } : {}),
          ...(clip.hashtags ? { hashtags: clip.hashtags.slice(0, 12) } : {}),
          ...(clip.thumbnailText ? { thumbnailText: clip.thumbnailText.slice(0, 120) } : {}),
          videoUrl: clip.videoUrl.slice(0, 2048),
          thumbnailUrl: clip.thumbnailUrl.slice(0, 2048),
          subtitleSrtUrl: clip.subtitleSrtUrl.slice(0, 2048),
          subtitleVttUrl: clip.subtitleVttUrl.slice(0, 2048),
          captionStyle: clip.captionStyle,
          captionsEnabled: clip.captionsEnabled,
          aspectRatio: clip.aspectRatio,
          cropXOffset: clip.cropXOffset,
          framingMode: clip.framingMode,
          width: clip.width,
          height: clip.height,
          fps: clip.fps,
          renderStatus: clip.renderStatus,
        });
      }
    }
  }

  const completedClipIds =
    snapshot.status === 'Completed' && Array.isArray(snapshot.clips)
      ? snapshot.clips.map((c) => c.clipId).slice(0, 100)
      : undefined;

  const projectIsTerminal =
    project.projectStatus === 'Completed' || project.projectStatus === 'completed';

  if (!projectIsTerminal || (completedClipIds && !project.generatedClipIds)) {
    const mappedProjectStatus: ProjectStatus =
      snapshot.status === 'Completed'
        ? 'Completed'
        : snapshot.status === 'Failed'
          ? 'Failed'
          : snapshot.status === 'Cancelled'
            ? 'uploaded'
            : (snapshot.status as ProjectStatus);

    if (
      project.projectStatus !== mappedProjectStatus ||
      (snapshot.projectArtifacts && !project.transcriptUrl) ||
      (completedClipIds && !project.generatedClipIds)
    ) {
      await updateProjectDoc(project.projectId, {
        projectStatus: mappedProjectStatus,
        ...(completedClipIds ? { generatedClipIds: completedClipIds } : {}),
        ...(snapshot.projectArtifacts
          ? {
              duration: Math.round(snapshot.projectArtifacts.durationSeconds),
              videoWidth: snapshot.projectArtifacts.width,
              videoHeight: snapshot.projectArtifacts.height,
              videoFps: snapshot.projectArtifacts.fps,
              hasAudio: snapshot.projectArtifacts.hasAudio,
              detectedLanguage: snapshot.projectArtifacts.detectedLanguage.slice(0, 64),
              audioUrl: snapshot.projectArtifacts.audioUrl.slice(0, 2048),
              transcriptUrl: snapshot.projectArtifacts.transcriptUrl.slice(0, 2048),
              thumbnailUrl: snapshot.projectArtifacts.thumbnailUrl.slice(0, 2048),
            }
          : {}),
      });
    }
  }
}

export function subscribeUserProjects(
  userId: string,
  onData: (projects: VideoProject[]) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const path = 'projects';
  const q = query(collection(db, 'projects'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as VideoProject);
      list.sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeUserClips(
  userId: string,
  onData: (clips: VideoClip[]) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const path = 'clips';
  const q = query(collection(db, 'clips'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as VideoClip);
      list.sort((a, b) => b.score - a.score || timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeUserJobs(
  userId: string,
  onData: (jobs: ProcessingJob[]) => void,
  onError: (error: Error) => void
): Unsubscribe {
  const path = 'jobs';
  const q = query(collection(db, 'jobs'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as ProcessingJob);
      list.sort((a, b) => timestampToMillis(b.createdAt) - timestampToMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}
