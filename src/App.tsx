import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from './components/DashboardLayout';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthProvider } from './contexts/AuthContext';
import { ToastProvider } from './contexts/ToastContext';
import { WorkspaceProvider } from './contexts/WorkspaceContext';
import { AuthPage } from './pages/AuthPage';
import { LandingPage } from './pages/LandingPage';
import { ClipsPage } from './pages/dashboard/ClipsPage';
import { DownloadsPage } from './pages/dashboard/DownloadsPage';
import { EditorPage } from './pages/dashboard/EditorPage';
import { HelpPage } from './pages/dashboard/HelpPage';
import { HistoryPage } from './pages/dashboard/HistoryPage';
import { NewProjectPage } from './pages/dashboard/NewProjectPage';
import { OverviewPage } from './pages/dashboard/OverviewPage';
import { ProjectsPage } from './pages/dashboard/ProjectsPage';
import { SettingsPage } from './pages/dashboard/SettingsPage';

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <WorkspaceProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/auth" element={<AuthPage />} />
                <Route
                  path="/dashboard"
                  element={
                    <ProtectedRoute>
                      <DashboardLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<OverviewPage />} />
                  <Route path="new" element={<NewProjectPage />} />
                  <Route path="projects" element={<ProjectsPage />} />
                  <Route path="clips" element={<ClipsPage />} />
                  <Route path="editor" element={<EditorPage />} />
                  <Route path="downloads" element={<DownloadsPage />} />
                  <Route path="history" element={<HistoryPage />} />
                  <Route path="settings" element={<SettingsPage />} />
                  <Route path="help" element={<HelpPage />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
              <OfflineIndicator />
            </BrowserRouter>
          </WorkspaceProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
