import { JobsWorkspace } from '@/components/JobsWorkspace';

export const metadata = {
  title: 'Mamius · Save opening'
};

export default function SavePage() {
  return <JobsWorkspace openSaveInitially />;
}
