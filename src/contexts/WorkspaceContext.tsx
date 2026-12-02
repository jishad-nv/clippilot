import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  deleteProjectCascadeFirestore,
  reconcileBackendJobToFirestore,
  subscribeUserClips,
  subscribeUserJobs,
  subscribeUserProjects,
  upsertExportSnapshotDoc,
} from '../services/firestoreService';
import {
  cancelBackendJob,
  deleteBackendProjectArtifacts,
  fetchAdminAiSettings,
  fetchBackendExports,
  fetchBackendJobs,
  fetchPhase2Architecture,
  fetchUploadConfig,
  retryBackendExport,
  retryBackendJob,
  startClipExport,
  type Phase2ArchitectureStatus,
} from '../services/uploadService';
import type {
  AdminAiSettings,
  BackendJobSnapshot,
  ExportJobSnapshot,
  ProcessingJob,
  UploadConfigResponse,
  VideoClip,
  VideoProject,
} from '../types/models';
import { isActiveJobStatus } from '../utils/validation';

interface WorkspaceContextValue {
  projects: VideoProject[];
  clips: VideoClip[];
  jobs: ProcessingJob[];
  backendJobs: BackendJobSnapshot[];
  exportsList: ExportJobSnapshot[];
  uploadConfig: UploadConfigResponse | null;
  phase2Engine: Phase2ArchitectureStatus | null;
  adminAiSettings: AdminAiSettings | null;
  isAdmin: boolean;
  loadingData: boolean;
  dataError: string | null;
  reloadUploadConfig: () => Promise<void>;
  refreshJobs: () => Promise<void>;
  refreshExports: () => Promise<void>;
  reloadAdminAiSettings: () => Promise<void>;
  retryJob: (jobId: string) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  startExport: (params: Parameters<typeof startClipExport>[0]) => Promise<ExportJobSnapshot>;
  retryExport: (exportId: string) => Promise<ExportJobSnapshot>;
  deleteProjectCascade: (projectId: string) => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function isActiveExportStatus(status: ExportJobSnapshot['status']): boolean {
  return status === 'Queued' || status === 'Preparing' || status === 'Rendering' || status === 'Uploading Results';
}

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, isVerified } = useAuth();
  const [projects, setProjects] = useState<VideoProject[]>([]);
  const [clips, setClips] = useState<VideoClip[]>([]);
  const [jobs, setJobs] = useState<ProcessingJob[]>([]);
  const [backendJobs, setBackendJobs] = useState<BackendJobSnapshot[]>([]);
  const [exportsList, setExportsList] = useState<ExportJobSnapshot[]>([]);
  const [uploadConfig, setUploadConfig] = useState<UploadConfigResponse | null>(null);
  const [phase2Engine, setPhase2Engine] = useState<Phase2ArchitectureStatus | null>(null);
  const [adminAiSettings, setAdminAiSettings] = useState<AdminAiSettings | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loadingData, setLoadingData] = useState(true);
  const [dataError, setDataError] = useState<string | null>(null);

  const projectsRef = useRef<VideoProject[]>([]);
  const clipsRef = useRef<VideoClip[]>([]);
  const jobsRef = useRef<ProcessingJob[]>([]);
  const reconcilingRef = useRef(false);

  projectsRef.current = projects;
  clipsRef.current = clips;
  jobsRef.current = jobs;

  const reloadUploadConfig = async () => {
    try {
      const cfg = await fetchUploadConfig();
      setUploadConfig(cfg);
    } catch (err) {
      console.error('Upload config fetch error:', err);
    }
  };

  const reloadAdminAiSettings = useCallback(async () => {
    if (!user || !isVerified) return;
    try {
      const res = await fetchAdminAiSettings();
      setIsAdmin(res.isAdmin);
      setAdminAiSettings(res.settings);
    } catch {
      // Ignore transient error
    }
  }, [user, isVerified]);

  const refreshExports = useCallback(async () => {
    if (!user || !isVerified) return;
    try {
      const latest = await fetchBackendExports();
      setExportsList(latest);
      for (const exp of latest.slice(0, 10)) {
        await upsertExportSnapshotDoc(exp).catch(() => {});
      }
    } catch (err) {
      console.error('Export polling error:', err);
    }
  }, [user, isVerified]);

  const refreshJobs = useCallback(async () => {
    if (!user || !isVerified) return;
    try {
      const [{ jobs: latestBackendJobs }, engineStatus] = await Promise.all([
        fetchBackendJobs(),
        fetchPhase2Architecture().catch(() => null),
      ]);
      setBackendJobs(latestBackendJobs);
      if (engineStatus) {
        setPhase2Engine(engineStatus);
      }

      if (!reconcilingRef.current && latestBackendJobs.length > 0) {
        reconcilingRef.current = true;
        try {
          for (const snapshot of latestBackendJobs) {
            await reconcileBackendJobToFirestore({
              snapshot,
              existingProjects: projectsRef.current,
              existingClips: clipsRef.current,
              existingJobs: jobsRef.current,
            }).catch((syncErr) => {
              console.error('Firestore job reconciliation error:', syncErr);
            });
          }
        } finally {
          reconcilingRef.current = false;
        }
      }
    } catch (err) {
      console.error('Backend job polling error:', err);
    }
  }, [user, isVerified]);

  const retryJob = async (jobId: string) => {
    await retryBackendJob(jobId);
    await refreshJobs();
  };

  const cancelJob = async (jobId: string) => {
    await cancelBackendJob(jobId);
    await refreshJobs();
  };

  const startExport = async (params: Parameters<typeof startClipExport>[0]) => {
    const expJob = await startClipExport(params);
    setExportsList((prev) => [expJob, ...prev.filter((e) => e.exportId !== expJob.exportId)]);
    await upsertExportSnapshotDoc(expJob).catch(() => {});
    return expJob;
  };

  const retryExport = async (exportId: string) => {
    const expJob = await retryBackendExport(exportId);
    setExportsList((prev) => prev.map((e) => (e.exportId === expJob.exportId ? expJob : e)));
    return expJob;
  };

  const deleteProjectCascade = async (projectId: string) => {
    if (!user) return;
    await deleteBackendProjectArtifacts(projectId).catch(() => {});
    await deleteProjectCascadeFirestore(user.uid, projectId);
    setBackendJobs((prev) => prev.filter((j) => j.projectId !== projectId));
    setExportsList((prev) => prev.filter((e) => e.projectId !== projectId));
  };

  useEffect(() => {
    void reloadUploadConfig();
  }, []);

  useEffect(() => {
    if (!user || !isVerified) {
      setProjects([]);
      setClips([]);
      setJobs([]);
      setBackendJobs([]);
      setExportsList([]);
      setPhase2Engine(null);
      setAdminAiSettings(null);
      setIsAdmin(false);
      setLoadingData(false);
      return;
    }

    setLoadingData(true);
    setDataError(null);
    let loadedProjects = false;
    let loadedClips = false;
    let loadedJobs = false;

    const markLoaded = () => {
      if (loadedProjects && loadedClips && loadedJobs) {
        setLoadingData(false);
      }
    };

    const unsubProjects = subscribeUserProjects(
      user.uid,
      (list) => {
        setProjects(list);
        loadedProjects = true;
        markLoaded();
      },
      (err) => {
        setDataError(err.message);
        setLoadingData(false);
      }
    );

    const unsubClips = subscribeUserClips(
      user.uid,
      (list) => {
        setClips(list);
        loadedClips = true;
        markLoaded();
      },
      (err) => {
        setDataError(err.message);
        setLoadingData(false);
      }
    );

    const unsubJobs = subscribeUserJobs(
      user.uid,
      (list) => {
        setJobs(list);
        loadedJobs = true;
        markLoaded();
      },
      (err) => {
        setDataError(err.message);
        setLoadingData(false);
      }
    );

    void refreshJobs();
    void refreshExports();
    void reloadAdminAiSettings();

    return () => {
      unsubProjects();
      unsubClips();
      unsubJobs();
    };
  }, [user, isVerified, refreshJobs, refreshExports, reloadAdminAiSettings]);

  // Poll backend worker whenever analysis jobs are active
  useEffect(() => {
    if (!user || !isVerified) return;
    const hasActiveBackend = backendJobs.some((j) => isActiveJobStatus(j.status));
    const hasActiveFirestore = jobs.some((j) => isActiveJobStatus(j.status));
    if (!hasActiveBackend && !hasActiveFirestore) return;

    const intervalId = window.setInterval(() => {
      void refreshJobs();
    }, 2500);

    return () => window.clearInterval(intervalId);
  }, [user, isVerified, backendJobs, jobs, refreshJobs]);

  // Poll backend export queue whenever exports are active
  useEffect(() => {
    if (!user || !isVerified) return;
    const hasActiveExports = exportsList.some((e) => isActiveExportStatus(e.status));
    if (!hasActiveExports) return;

    const intervalId = window.setInterval(() => {
      void refreshExports();
    }, 2000);

    return () => window.clearInterval(intervalId);
  }, [user, isVerified, exportsList, refreshExports]);

  return (
    <WorkspaceContext.Provider
      value={{
        projects,
        clips,
        jobs,
        backendJobs,
        exportsList,
        uploadConfig,
        phase2Engine,
        adminAiSettings,
        isAdmin,
        loadingData,
        dataError,
        reloadUploadConfig,
        refreshJobs,
        refreshExports,
        reloadAdminAiSettings,
        retryJob,
        cancelJob,
        startExport,
        retryExport,
        deleteProjectCascade,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
