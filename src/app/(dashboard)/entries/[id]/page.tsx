import { EntryView } from '@/components/ims/entry-view';

export default async function EntryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-3xl">
      <EntryView key={id} id={id} />
    </div>
  );
}
