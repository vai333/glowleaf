import { Suspense } from "react";
import { RunView } from "@/components/RunView";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense fallback={null}>
      <RunView id={id} />
    </Suspense>
  );
}
