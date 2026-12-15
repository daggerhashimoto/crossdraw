// All instruments share the same 20-unit drafting grid. Fine cuts sit
// behind the silhouette so they survive at control size.
function instrument(face: string, cuts?: string) {
  return function Glyph({
    size = 18,
    className,
  }: {
    size?: number;
    className?: string;
  }) {
    return (
      <svg
        className={className}
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="square"
        strokeLinejoin="miter"
        aria-hidden="true"
      >
        {cuts && <path opacity=".52" d={cuts} />}
        <path d={face} />
      </svg>
    );
  };
}

export const CrossdrawMark = instrument(
  "M8 2H5L1.5 5.5v9L5 18h3M12 2h3l3.5 3.5v9L15 18h-3M5.5 5.5l9 9m0-9-9 9",
  "M10 1v5m0 8v5M1.5 10H5m10 0h3.5",
);
export const SluiceGateIcon = instrument(
  "M3 18V4h14v14M6 4v9h8V4M8 1.5h4M10 2v5",
  "M6 9h8M1 16h6l3-1 3 1h6M8 18h4",
);
export const BridgeArcIcon = instrument(
  "M2 17V6m16 11V6M1 8h18M5 17c0-10 10-10 10 0",
  "M5 5h10M7 3h6M2 14h3m10 0h3M1 17h5m8 0h5",
);
export const EscapementIcon = instrument(
  "M4 4l-2 6 4 4 4-4 4 4 4-4-2-6M10 10V2m-2 0h4M8 16l2 2 2-2",
  "M4 10a6 6 0 1 1 12 0M6 8h8M2 15l3 3m10 0 3-3",
);
export const ClearingScaleIcon = instrument(
  "M2 4v9h16V4M6 6v3m8-3v3M10 2l2 2-2 2-2-2zM10 6v11",
  "M2 10h16M5 16h10",
);
export const RiskOculusIcon = instrument(
  "M1 10Q10-3 19 10 10 23 1 10ZM7 10a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  "M10 1v4m0 10v4m-8-5 2-1m12-6 2-1",
);
export const RadarSweepIcon = instrument(
  "M10 2a8 8 0 1 0 8 8M10 10l7-7M5 10h2m6 4 1 1",
  "M10 6a4 4 0 1 0 4 4M10 1v3m0 12v3M1 10h2m14 0h2",
);
const seal = "M6 2h8l4 4v8l-4 4H6l-4-4V6z";
export const LenderSealIcon = instrument("M10 5v8m-3-3 3 3 3-3M6 15h8", seal);
export const BorrowerSealIcon = instrument("M10 15V7m-3 3 3-3 3 3M6 5h8", seal);
export const RollbackIcon = instrument(
  "M7 3 2 8l5 5M3 8h10a4 4 0 0 1 0 8H8",
  "M10 5h4l4 3M2 5v6",
);
export const CheckSealIcon = instrument("m5.5 10 3 3 6-7", seal);
export const VetoMarkIcon = instrument("M4 16 16 4M5 10h2m6 0h2", seal);
export const ReceiptStampIcon = instrument(
  "M5 2h10v9M5 5v13l3-2 2 2 2-2 3 2v-4M8 6h4M8 9h2m1 4 2 1 4-4",
  "M2 4h3m10 0h3M8 12h1",
);
export const ExternalDiagonalIcon = instrument(
  "M4 16 16 4M7 4h9v9",
  "M3 8V4h1m8 13h4v-1",
);
export const ArrowFlowIcon = instrument(
  "M2 10h15m-6-6 6 6-6 6",
  "M2 7h4m-4 6h4",
);
export const CopyGlyphIcon = instrument(
  "M7 6h7l3 3v9H7zM3 14V2h9",
  "M13 6v4h4m-7 4h4",
);
export const RefreshArcIcon = instrument(
  "M17 3v5h-5M3 17v-5h5m9-4A7.2 7.2 0 0 0 4 6m-1 6a7.2 7.2 0 0 0 13 2",
  "M9 10h2m-1-1v2",
);
export const WalletKeyIcon = instrument(
  "M17 6V4H3v12h14v-3M18 8h-6l-2 2 2 2h6zM14 10h.5",
  "M5 2h9M6 7v6",
);
export const ClusterNodeIcon = instrument(
  "M10 2l3 3-3 3-3-3zM4 12l3 3-3 3-3-3zm12 0 3 3-3 3-3-3z",
  "M8 6l-4 6m12 0-4-6M7 15h6",
);
export const ChevronGlyphIcon = instrument("M7 4l6 6-6 6", "M3 8l2 2-2 2");
export const SearchLensIcon = instrument(
  "M2 8a6 6 0 1 0 12 0A6 6 0 1 0 2 8m11 5 5 5",
  "M5 8h6M8 5v6m6 9 4-4",
);
export const PlusMinusGlyph = instrument("M4 10h12", "M10 4v12");
export const PauseGlyph = instrument("M7 5v10m6-10v10", "M3 7v6m14-6v6");
export const PlayGlyph = instrument("M6 4v12l10-6z", "M3 6v8");
