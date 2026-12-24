/**
 * Project file format. Lengths use the nearest `units` setting: the feature, pattern or dimension itself,
 * then its part, then the project.
 */
export type Units = 'mm' | 'in';
export type Modifier = 'RFS' | 'MMC' | 'LMC';
export type ClearanceFit = 'close' | 'normal' | 'loose';

export type SizeSpec =
  | { min: number; max: number }
  /** Signed deviations: 20 g6 is { nominal: 20, upper: -0.007, lower: -0.020 }. */
  | { nominal: number; upper: number; lower: number }
  /**
   * ISO 286 class, e.g. { nominal: 20, class: "H7" }, or ANSI B4.1 inch fit, e.g. { nominal: 0.75, class: "RC4" }.
   * Give both mating features the same B4.1 class: holes and slots get its hole limits, pins and tabs its shaft limits.
   */
  | { nominal: number; class: string }
  /** Standard clearance hole for a library fastener. */
  | { clearanceFor: string; fit?: ClearanceFit };

export interface PositionCallout {
  /** Diametral zone (total width for slots and tabs). */
  tolerance: number;
  modifier?: Modifier;
  /** Lower segment of a composite callout. Patterns only. */
  lower?: number;
}

export type FeatureKind = 'hole' | 'pin' | 'slot' | 'tab' | 'plane';
export interface Feature {
  id: string;
  name?: string;
  kind: FeatureKind;
  units?: Units;
  size?: SizeSpec;
  position?: PositionCallout;
}

export interface Pattern {
  id: string;
  name?: string;
  kind: 'clearance' | 'tapped' | 'pressed';
  units?: Units;
  count: number;
  /** Hole centres [x, y]. Recorded for drawings and reports; not used in the math. */
  layout?: [number, number][];
  /** Clearance patterns only. */
  size?: SizeSpec;
  position: PositionCallout;
  /** Clearance patterns: maximum part thickness at the holes. */
  thickness?: number;
  /** Tapped and pressed patterns: minimum engagement depth. */
  engagement?: number;
  /** Tapped and pressed patterns: projected zone height, or true if it covers the full projection. */
  projected?: boolean | number;
}

export interface DatumShift { feature: string; /** Size of the datum feature simulator. */ boundary: number }

export interface LinearDimension {
  id: string;
  name?: string;
  type: 'linear';
  units?: Units;
  from: string;
  to: string;
  /** Signed distance from `from` to `to` along the stack direction. */
  nominal: number;
  upper?: number;
  lower?: number;
  /** Basic dimension: variation comes from profile or position instead. */
  basic?: boolean;
  /** Total profile zone, equally disposed. */
  profile?: number;
  /** Add the position callout of this end's feature. */
  positionOf?: 'from' | 'to';
  datumShift?: DatumShift;
}

export interface CoaxialControl {
  id: string;
  name?: string;
  type: 'coaxial';
  units?: Units;
  from: string;
  to: string;
  /** position: diametral zone. runout: total indicator reading. play: diametral internal play. */
  control: 'position' | 'runout' | 'play';
  /** For position, defaults to the `to` feature's callout. */
  tolerance?: number;
  modifier?: Modifier;
  datumShift?: DatumShift;
}
export type Dimension = LinearDimension | CoaxialControl;

export interface Part {
  id: string;
  name?: string;
  number?: string;
  revision?: string;
  units?: Units;
  datums?: { label: string; feature: string }[];
  features: Feature[];
  patterns?: Pattern[];
  dimensions?: Dimension[];
}

/** A second or later use of a part. Without instances, a part is used once under its own id. */
export interface Instance { id: string; part: string }

export interface CustomFastener { id: string; name?: string; units?: Units; size: SizeSpec }

export type Float = 'free' | 'centered' | { biased: 1 | -1 };

export interface ContactMate { id: string; name?: string; type: 'contact'; a: string; b: string }
export interface FitMate {
  id: string; name?: string; type: 'fit'; a: string; b: string;
  float?: Float;
  /** Required clearance range. Negative is interference. Project units. */
  limits?: { min?: number; max?: number };
}
export interface BoltedMate {
  id: string; name?: string; type: 'bolted';
  /** Library designation ("M6", "1/4-20", "DOWEL 6") or a custom fastener id. */
  fastener: string;
  /** Pattern references. For a fixed joint list parts outward from the tapped or pressed one. */
  patterns: string[];
  /** What locates the parts: decides which composite position segment governs fastener fit. */
  locatedBy?: 'pattern' | 'datums';
  float?: Float;
  /** Floating joints: require H = F + T for each part alone, instead of letting parts share clearance. */
  checkEachPart?: boolean;
  /** Share of the available tolerance suggested for the first pattern of a pair (in a fixed joint, the clearance pattern). Default 0.5. */
  splitRatio?: number;
}
export type Mate = ContactMate | FitMate | BoltedMate;

export interface StackEnd { ref: string; side?: '+' | '-' | 'center' }
export interface Stack {
  id: string;
  name?: string;
  direction: 'linear' | 'radial';
  start: StackEnd;
  end: StackEnd;
  /** Dimension and mate ids in order. Omit to use the shortest path. */
  path?: string[];
  limits?: { min?: number; max?: number };
  /** Monte Carlo distribution overrides by contributor id. */
  distributions?: Record<string, 'normal' | 'uniform'>;
  /** Safety factor for the second RSS result. Default 1.5. Plain RSS is always reported too. */
  rssFactor?: number;
}

export interface Project {
  schemaVersion: 1;
  name: string;
  units: Units;
  standard?: string;
  parts: Part[];
  instances?: Instance[];
  fasteners?: CustomFastener[];
  mates?: Mate[];
  stacks?: Stack[];
}
