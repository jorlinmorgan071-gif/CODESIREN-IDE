// app/src/components/AppErrorBoundary.tsx
// Phase 1, Item 2 — Robust / No Crash: the application-root error boundary.
//
// Catches any uncaught render error anywhere in the React tree and renders
// <RecoveryPanel boundaryError={...} /> so the user sees a recovery surface
// (error message + Reload Application) instead of a blank screen. The same
// RecoveryPanel component, mounted inside ChatPanel without a boundaryError,
// keeps listening for task:recovery-needed WS events when the tree is healthy.
//
// This satisfies acceptance criterion: "An app-root ErrorBoundary catches any
// uncaught render error and shows the RecoveryPanel."
import { Component, type ReactNode } from 'react';
import { RecoveryPanel } from '@/components/chat/RecoveryPanel';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  error: { message: string; stack?: string } | null;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error: { message: error.message, stack: error.stack } };
  }

  componentDidCatch(error: Error, info: { componentStack: string }): void {
    // Surface the crash to dev tools / server logs without crashing the
    // process. The HTTP response is unaffected — this is a client-only
    // boundary; the server's own unhandledRejection handler covers the backend.
    console.error('[AppErrorBoundary] uncaught render error:', error, info.componentStack);
  }

  render(): ReactNode {
    return this.state.error ? (
      <RecoveryPanel boundaryError={this.state.error} />
    ) : (
      this.props.children
    );
  }
}
