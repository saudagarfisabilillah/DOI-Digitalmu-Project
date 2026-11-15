import React from 'react';
import { AuthGate } from './components/AuthGate';
import { AnalyticsView } from './components/AnalyticsView';
import { ChatView } from './components/ChatView';
import { DocumentsView } from './components/DocumentsView';
import { EventsView } from './components/EventsView';
import { IntegrationsView } from './components/IntegrationsView';
import { OverviewView } from './components/OverviewView';
import { TasksView } from './components/TasksView';
import { TeamView } from './components/TeamView';
import { WorkspaceShell } from './components/WorkspaceShell';
import { PortalProvider, usePortal } from './context/PortalContext';

const ActiveViewRouter: React.FC = () => {
  const { activeView } = usePortal();

  switch (activeView) {
    case 'tasks':
      return <TasksView />;
    case 'events':
      return <EventsView />;
    case 'analytics':
      return <AnalyticsView />;
    case 'documents':
      return <DocumentsView />;
    case 'chat':
      return <ChatView />;
    case 'integrations':
      return <IntegrationsView />;
    case 'team':
      return <TeamView />;
    case 'overview':
    default:
      return <OverviewView />;
  }
};

export default function App() {
  return (
    <PortalProvider>
      <AuthGate>
        <WorkspaceShell>
          <ActiveViewRouter />
        </WorkspaceShell>
      </AuthGate>
    </PortalProvider>
  );
}
