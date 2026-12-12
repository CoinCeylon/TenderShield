import type * as __compactRuntime from '@midnight-ntwrk/compact-runtime';

export enum Phase { DRAFT = 0,
                    OPEN = 1,
                    REVEAL = 2,
                    EVALUATED = 3,
                    AWARDED = 4,
                    NO_AWARD = 5,
                    CANCELLED = 6
}

export type Rules = { buyer: Uint8Array;
                      tender: Uint8Array;
                      budget: bigint;
                      submissionEnd: bigint;
                      revealEnd: bigint;
                      minExperience: bigint;
                      minWarranty: bigint
                    };

export type Supplier = { identity: Uint8Array;
                         organization: Uint8Array;
                         experienceCeiling: bigint;
                         warrantyCeiling: bigint;
                         attestation: Uint8Array
                       };

export type BidV2 = { domain: Uint8Array;
                      version: bigint;
                      network: Uint8Array;
                      address: Uint8Array;
                      tender: Uint8Array;
                      supplier: Uint8Array;
                      amount: bigint;
                      experience: bigint;
                      warranty: bigint
                    };

export type Slot = { supplier: Uint8Array; revealed: boolean; amount: bigint };

export type Witnesses<PS> = {
  identitySecret(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
  bidAmount(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, bigint];
  bidExperience(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, bigint];
  bidWarranty(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, bigint];
  bidNonce(context: __compactRuntime.WitnessContext<Ledger, PS>): [PS, Uint8Array];
}

export type ImpureCircuits<PS> = {
  publish(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancel(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  advance(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submit(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  reveal(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  evaluate(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  award(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  noAward(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type ProvableCircuits<PS> = {
  publish(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancel(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  advance(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submit(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  reveal(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  evaluate(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  award(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  noAward(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type PureCircuits = {
  identity(secret_0: Uint8Array): Uint8Array;
  encodeCommitment(bid_0: BidV2, nonce_0: Uint8Array): Uint8Array;
}

export type Circuits<PS> = {
  identity(context: __compactRuntime.CircuitContext<PS>, secret_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  encodeCommitment(context: __compactRuntime.CircuitContext<PS>,
                   bid_0: BidV2,
                   nonce_0: Uint8Array): Promise<__compactRuntime.CircuitResults<PS, Uint8Array>>;
  publish(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  cancel(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  advance(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  submit(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  reveal(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  evaluate(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  award(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
  noAward(context: __compactRuntime.CircuitContext<PS>): Promise<__compactRuntime.CircuitResults<PS, []>>;
}

export type Ledger = {
  readonly rules: Rules;
  readonly registryCount: bigint;
  registry: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Supplier;
    [Symbol.iterator](): Iterator<[Uint8Array, Supplier]>
  };
  readonly phase: Phase;
  commitments: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): Uint8Array;
    [Symbol.iterator](): Iterator<[Uint8Array, Uint8Array]>
  };
  indices: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: Uint8Array): boolean;
    lookup(key_0: Uint8Array): bigint;
    [Symbol.iterator](): Iterator<[Uint8Array, bigint]>
  };
  slots: {
    isEmpty(): boolean;
    size(): bigint;
    member(key_0: bigint): boolean;
    lookup(key_0: bigint): Slot;
    [Symbol.iterator](): Iterator<[bigint, Slot]>
  };
  readonly nextIndex: bigint;
  readonly winnerPresent: boolean;
  readonly winner: Uint8Array;
  readonly winningAmount: bigint;
  readonly winningIndex: bigint;
}

export declare class Contract<PS = any, W extends Witnesses<PS> = Witnesses<PS>> {
  witnesses: W;
  circuits: Circuits<PS>;
  impureCircuits: ImpureCircuits<PS>;
  provableCircuits: ProvableCircuits<PS>;
  constructor(witnesses: W);
  initialState(context: __compactRuntime.ConstructorContext<PS>,
               config_0: Rules,
               count_0: bigint,
               suppliers_0: Supplier[]): Promise<__compactRuntime.ConstructorResult<PS>>;
}

export declare function ledger(state: __compactRuntime.StateValue | __compactRuntime.ChargedState): Ledger;
export declare const pureCircuits: PureCircuits;
export declare const expectedVk: Record<string, string>;
export declare const circuitSignatures: __compactRuntime.CircuitSignatures;
export declare const declaredInterfaces: __compactRuntime.DeclaredInterfaces;
