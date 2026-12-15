import { ClusterNodeIcon, SluiceGateIcon } from "./icons";

export function Environment({ devnet }: { devnet: boolean }) {
  return (
    <div
      className="seg environment"
      role="group"
      aria-label="Execution environment"
    >
      <button
        aria-pressed={!devnet}
        onClick={() => {
          if (devnet) location.assign("/");
        }}
      >
        <SluiceGateIcon size={16} /> Local LiteSVM
      </button>
      <button
        aria-pressed={devnet}
        onClick={() => {
          if (!devnet) location.assign("/?devnet");
        }}
      >
        <ClusterNodeIcon size={16} /> Solana Devnet
      </button>
    </div>
  );
}
