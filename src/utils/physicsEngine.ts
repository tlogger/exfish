import type { BaitConfig, LureShape, RodPower } from './tackleCalibration';

const G = 9.80665;
const RHO_PE = 970.0; // kg/m^3
const RHO_MONO = 1140.0; // kg/m^3 (Nylon monofilament)
const RHO_FLUORO = 1780.0; // kg/m^3 (PVDF fluorocarbon)
const RHO_LEAD = 11.34; // g/cm^3 (납 메탈지그/지그헤드 기준)
const Z0_SEA = 0.0002; // 해상 거칠기 길이 (m)

export type LineMaterial = 'PE' | 'MONO' | 'FLUORO';

export const REEL_SPOOL_DIA_MM: Record<string, number> = {
  '1000': 39,
  '2000': 43,
  '2500': 46,
  '3000': 48,
  '4000': 52,
  '5000': 54,
  '6000': 57,
  '8000': 61,
  '10000': 66,
  '14000': 69,
  multiplier: 34,
};

export interface PeLineSpec {
  dMm: number;
  rho: number;
}

const PE_TABLE: Array<{ size: number; dMm: number }> = [
  { size: 0.4, dMm: 0.104 },
  { size: 0.6, dMm: 0.128 },
  { size: 0.8, dMm: 0.148 },
  { size: 1.0, dMm: 0.165 },
  { size: 1.5, dMm: 0.205 },
  { size: 2.0, dMm: 0.235 },
  { size: 3.0, dMm: 0.285 },
];

export function getPeLineSpec(peSize: number): PeLineSpec {
  const s = Math.max(0.3, Math.min(4.0, peSize || 0.8));
  if (s <= PE_TABLE[0].size) {
    return { dMm: PE_TABLE[0].dMm * Math.sqrt(s / PE_TABLE[0].size), rho: RHO_PE };
  }
  for (let i = 0; i < PE_TABLE.length - 1; i++) {
    const a = PE_TABLE[i];
    const b = PE_TABLE[i + 1];
    if (s <= b.size) {
      const t = (s - a.size) / (b.size - a.size);
      return { dMm: a.dMm + t * (b.dMm - a.dMm), rho: RHO_PE };
    }
  }
  const last = PE_TABLE[PE_TABLE.length - 1];
  return { dMm: last.dMm * Math.sqrt(s / last.size), rho: RHO_PE };
}

/**
 * 라인 재질(PE / MONO / FLUORO) 및 호수(号) 기준 직경(mm)·밀도(kg/m³) 반환
 */
export function getLineSpec(lineType: LineMaterial = 'PE', sizeHo: number = 0.8): PeLineSpec {
  if (lineType === 'PE') {
    return getPeLineSpec(sizeHo);
  }
  // 일본 표준 호수(号) → 직경(mm): d ≈ 0.165 * sqrt(号)
  const safeHo = Math.max(0.3, Math.min(20, sizeHo || 1.5));
  const dMm = Math.round(0.165 * Math.sqrt(safeHo) * 1000) / 1000;
  return {
    dMm,
    rho: lineType === 'FLUORO' ? RHO_FLUORO : RHO_MONO,
  };
}

/** Magnus-Tetens 습윤 공기 밀도 (kg/m^3) */
export function calcAirDensity(tempC = 15, pressureHpa = 1013.25, humidityPct = 60): number {
  const T_K = tempC + 273.15;
  const P_Pa = pressureHpa * 100.0;
  const p_sat = 610.94 * Math.exp((17.625 * tempC) / (tempC + 243.04));
  const p_v = (Math.max(0, Math.min(100, humidityPct)) / 100.0) * p_sat;
  const p_d = P_Pa - p_v;
  return p_d / (287.058 * T_K) + p_v / (461.495 * T_K);
}

/** UNESCO EOS-80 해수 밀도 (kg/m^3) */
export function calcSeawaterDensity(tempC = 15, salinityPsu = 34.0, depthM = 0): number {
  const T_w = tempC;
  const S_psu = salinityPsu;
  const rho_0 =
    999.842594 +
    6.793952e-2 * T_w -
    9.09529e-3 * T_w * T_w +
    1.001685e-4 * Math.pow(T_w, 3) -
    1.120083e-6 * Math.pow(T_w, 4) +
    6.536332e-9 * Math.pow(T_w, 5);
  const A =
    8.24493e-1 -
    4.0899e-3 * T_w +
    7.6438e-5 * T_w * T_w -
    8.2467e-7 * Math.pow(T_w, 3) +
    5.3875e-9 * Math.pow(T_w, 4);
  const B = -5.72466e-3 + 1.0227e-4 * T_w - 1.6546e-6 * T_w * T_w;
  const C = 4.8314e-4;
  const rho_atm = rho_0 + A * S_psu + B * Math.pow(S_psu, 1.5) + C * S_psu * S_psu;
  if (depthM <= 0) return rho_atm;
  const p_bar = (rho_atm * G * depthM) / 1e5;
  const Kw =
    19652.21 +
    148.4206 * T_w -
    2.327105 * T_w * T_w +
    1.360477e-2 * Math.pow(T_w, 3) -
    5.155288e-5 * Math.pow(T_w, 4);
  const K0 =
    Kw +
    (54.6746 - 0.603459 * T_w + 1.09987e-2 * T_w * T_w - 6.167e-5 * Math.pow(T_w, 3)) * S_psu +
    (7.944e-2 + 1.6483e-2 * T_w - 5.3009e-4 * T_w * T_w) * Math.pow(S_psu, 1.5);
  return rho_atm / (1.0 - p_bar / (K0 + 3.24 * p_bar));
}

export interface RodPhysicsSpec {
  L_m: number;
  opt_g: number;
  mod_T: number;
  eta_base: number;
  mu_g: number;
  h_rel: number;
  d_strip_mm: number;
  L_drop: number;
  omega_cast: number;
}

export function resolveRodPhysicsSpec(
  rodPower: RodPower,
  rodLengthM: number,
  baitConfig?: BaitConfig
): RodPhysicsSpec {
  // 원투대(SURF) 또는 4.0m 이상 릴찌대(ISO)
  if (rodPower === 'SURF') {
    return {
      L_m: Math.min(4.8, Math.max(3.6, rodLengthM || 4.2)),
      opt_g: 80.0,
      mod_T: 30,
      eta_base: 1.15,
      mu_g: 0.09,
      h_rel: 2.8,
      d_strip_mm: 30.0,
      L_drop: 1.1,
      omega_cast: 9.8,
    };
  }

  if (rodLengthM >= 4.0 && baitConfig?.castingBallSubMode === 'VARIANT_FLOAT') {
    return {
      L_m: Math.min(6.0, Math.max(4.0, rodLengthM)),
      opt_g: 18.0,
      mod_T: 24,
      eta_base: 1.0,
      mu_g: 0.09,
      h_rel: 3.5,
      d_strip_mm: 16.0,
      L_drop: 1.2,
      omega_cast: 6.5, // 5.3m 릴찌대/크릴 로빙 스윙 각속도
    };
  }

  const L_m = Math.max(1.6, Math.min(3.5, rodLengthM || 2.59));
  const actionMap: Record<Exclude<RodPower, 'SURF'>, Omit<RodPhysicsSpec, 'L_m'>> = {
    UL: { opt_g: 4.0, mod_T: 30, eta_base: 1.06, mu_g: 0.09, h_rel: 2.0, d_strip_mm: 16.0, L_drop: 0.65, omega_cast: 10.2 },
    L:  { opt_g: 12.0, mod_T: 30, eta_base: 1.12, mu_g: 0.09, h_rel: 2.2, d_strip_mm: 20.0, L_drop: 0.75, omega_cast: 10.4 },
    ML: { opt_g: 16.0, mod_T: 33, eta_base: 1.14, mu_g: 0.08, h_rel: 2.3, d_strip_mm: 20.0, L_drop: 0.80, omega_cast: 10.5 },
    M:  { opt_g: 22.0, mod_T: 35, eta_base: 1.15, mu_g: 0.075, h_rel: 2.3, d_strip_mm: 20.0, L_drop: 0.85, omega_cast: 10.5 },
    MH: { opt_g: 32.0, mod_T: 35, eta_base: 1.18, mu_g: 0.085, h_rel: 2.5, d_strip_mm: 28.0, L_drop: 1.00, omega_cast: 10.5 },
    H:  { opt_g: 45.0, mod_T: 38, eta_base: 1.20, mu_g: 0.09, h_rel: 2.6, d_strip_mm: 30.0, L_drop: 1.05, omega_cast: 10.6 },
  };
  return { L_m, ...actionMap[rodPower] };
}

export interface RigPhysicsParams {
  m_g: number;
  V_cm3: number;
  CdA_air: number;   // cm^2
  CdA_water: number; // cm^2
  ClCd: number;
  holeF: number;
  /** 수중 침강 전용 질량/체적/항력 (구멍찌·던질찌처럼 본체가 수면에 남고 지그헤드·웜만 침강하는 경우 분리) */
  sink_m_g?: number;
  sink_V_cm3?: number;
  sink_CdA_water?: number;
}

const SHAPE_DRAG_MULT: Record<LureShape, { air: number; water: number }> = {
  STRAIGHT: { air: 0.78, water: 0.78 },
  GRUB:     { air: 1.00, water: 1.00 },
  SHAD:     { air: 1.28, water: 1.32 },
  MINNOW:   { air: 0.90, water: 0.92 },
};

/**
 * 채비 종류/무게/트레일러(길이·형상)를 3D RK4 물리 파라미터(질량, 체적, CdA, ClCd)로 변환.
 * - 메탈지그는 납(11.34 g/cm³) 기준 고정
 * - 구멍찌는 유선형 도토리형 실제 항력(CdA_air ≈ 1.65 cm²) 반영 (맞바람 과대항력 보정)
 */
export function resolveRigPhysicsParams(
  weightGrams: number,
  baitConfig?: BaitConfig
): RigPhysicsParams {
  const type = baitConfig?.type ?? 'LURE';
  const shape: LureShape = baitConfig?.shape ?? 'GRUB';
  const lenIn = Math.max(0.5, Math.min(5.0, baitConfig?.lengthInches ?? 2.0));
  const shapeMult = SHAPE_DRAG_MULT[shape] ?? SHAPE_DRAG_MULT.GRUB;
  const lenFactor = Math.pow(lenIn / 2.0, 0.75);

  if (type === 'METAL') {
    const m_g = Math.max(1.0, baitConfig?.metalWeightGrams ?? weightGrams);
    const V_cm3 = m_g / RHO_LEAD;
    const scale = Math.pow(m_g / 30.0, 2 / 3);
    return {
      m_g,
      V_cm3,
      CdA_air: 1.25 * scale,
      CdA_water: 1.15 * scale,
      ClCd: 0.0,
      holeF: 0.0,
    };
  }

  if (type === 'LIVE') {
    const m_g = Math.max(5.0, weightGrams);
    const V_cm3 = m_g / RHO_LEAD + 1.5;
    const scale = Math.pow(m_g / 30.0, 2 / 3);
    return {
      m_g,
      V_cm3,
      CdA_air: 2.20 * scale,
      CdA_water: 2.10 * scale,
      ClCd: 0.0,
      holeF: 0.0,
    };
  }

  if (type === 'LURE' && baitConfig?.lureSubMode === 'JUKKUMI') {
    const egiW = baitConfig.egiWeightGrams ?? weightGrams;
    const sinkerW = baitConfig.sinkerWeightGrams ?? 0;
    const m_g = Math.max(3.0, egiW + sinkerW);
    const scale = Math.pow(egiW / 22.0, 2 / 3);
    // 에기 본체 유효침강량(≈2.99g @22g) + 추가 봉돌(납 비중)
    const V_cm3 = egiW * 0.843 + sinkerW / RHO_LEAD;
    return {
      m_g,
      V_cm3,
      CdA_air: 3.50 * scale + (sinkerW > 0 ? 0.35 * Math.pow(sinkerW / 10, 2 / 3) : 0),
      CdA_water: 3.00 * scale + (sinkerW > 0 ? 0.30 * Math.pow(sinkerW / 10, 2 / 3) : 0),
      ClCd: sinkerW > 5 ? 0.35 : 0.72,
      holeF: 0.0,
    };
  }

  if (type === 'CASTING_BALL') {
    const isHoleFloat = baitConfig?.castingBallSubMode === 'VARIANT_FLOAT';
    const ballW = Math.max(1.0, baitConfig?.castingBallWeightGrams ?? weightGrams);
    const jhW = Math.max(0.2, baitConfig?.jigheadWeightGrams ?? (isHoleFloat ? 1.2 : 0.4));
    const wormW = Math.max(0.2, baitConfig?.weightGrams ?? 0.6);
    const m_g = ballW + jhW + wormW;
    // 웜 트레일러(길이·형상)의 공중 플랩 항력 + 지그헤드 납 헤드 단면적 항력
    const trailerAir = 0.72 * lenFactor * shapeMult.air;
    const jhAir = 0.18 * Math.pow(jhW / 2.0, 2 / 3);
    const trailerWater = 1.15 * lenFactor * shapeMult.water * Math.pow(Math.max(0.5, jhW / 2.0), 0.12);

    // 수중 침강은 본체(구멍찌/던질찌)를 제외하고 지그헤드 + 웜 트레일러만 침강
    const sink_m_g = jhW + wormW;
    const sink_V_cm3 = jhW / RHO_LEAD + wormW / 1.04;
    // 찌 구멍 통과 마찰: 기본 수막 점성 마찰(0.0010 N) + 지그헤드 유효중량(장력) 비례 캡스턴 마찰(10%)
    const sinkEffKg = Math.max(0, (sink_m_g - 1.025 * sink_V_cm3) * 1e-3);
    const dynamicHoleF = 0.0010 + 0.10 * sinkEffKg * G;

    if (isHoleFloat) {
      // 구멍찌: 유선형 도토리형 몸체(Ø24~26mm, Cd ≈ 0.36 => CdA ≈ 1.85 cm²) + 지그헤드·미끼
      // 맞바람에서도 구멍찌 자체가 과도한 항력을 유발하지 않는 실측 특성 반영
      const scale = Math.pow(ballW / 15.0, 2 / 3);
      return {
        m_g,
        V_cm3: m_g / 1.025,
        CdA_air: 1.85 * scale + jhAir + trailerAir,
        CdA_water: trailerWater,
        ClCd: 0.0,
        holeF: dynamicHoleF,
        sink_m_g,
        sink_V_cm3,
        sink_CdA_water: trailerWater,
      };
    }

    // 던질찌 (REAL_BALL / Bombarda): F(플로팅) / SS(슬로우싱킹) / S(싱킹) 타입별 침강 물리 분리
    const scale = Math.pow(ballW / 16.6, 2 / 3);
    const sinkType = baitConfig?.castingBallSinkType ?? 'F';

    if (sinkType === 'SS' || sinkType === 'S') {
      // SS(슬로우싱킹: 본체 유효침강량 ~8%), S(싱킹: 본체 유효침강량 ~30%)는 본체+지그헤드+웜이 함께 침강
      const ballEffSinkG =
        sinkType === 'S'
          ? Math.max(2.0, ballW * 0.30)
          : Math.max(0.6, ballW * 0.08);
      const combinedSinkM = ballW + jhW + wormW;
      const combinedSinkV = Math.max(0.5, (ballW - ballEffSinkG) / 1.025) + jhW / RHO_LEAD + wormW / 1.04;
      const combinedWaterCdA = 1.45 * scale + trailerWater;
      return {
        m_g,
        V_cm3: combinedSinkV,
        CdA_air: 1.55 * scale + jhAir + trailerAir,
        CdA_water: combinedWaterCdA,
        ClCd: 0.0,
        holeF: 0.0, // 본체와 지그헤드가 함께 침강하므로 유동 구멍 마찰 없음
        sink_m_g: combinedSinkM,
        sink_V_cm3: combinedSinkV,
        sink_CdA_water: combinedWaterCdA,
      };
    }

    // F(플로팅): 본체는 수면에 떠 있고 지그헤드 + 웜만 찌 구멍을 통과하며 바닥 침강
    return {
      m_g,
      V_cm3: m_g / 1.025,
      CdA_air: 1.55 * scale + jhAir + trailerAir,
      CdA_water: trailerWater,
      ClCd: 0.0,
      holeF: dynamicHoleF,
      sink_m_g,
      sink_V_cm3,
      sink_CdA_water: trailerWater,
    };
  }

  // LURE (지그헤드 / 씽커 + 웜): weightGrams는 납 헤드/싱커 단독 무게, baitConfig.weightGrams는 웜 자중
  const headMass = Math.max(0.4, weightGrams);
  const wormMass = Math.max(0, baitConfig?.weightGrams ?? 0);
  const m_g = headMass + wormMass;
  const V_cm3 = headMass / RHO_LEAD + wormMass / 1.04;
  const baseCdA = 1.32 * lenFactor * shapeMult.air * Math.pow(Math.max(0.5, headMass / 2.0), 0.12);
  const baseCdAWater = 1.32 * lenFactor * shapeMult.water * Math.pow(Math.max(0.5, headMass / 2.0), 0.12);

  return {
    m_g,
    V_cm3,
    CdA_air: baseCdA,
    CdA_water: baseCdAWater,
    ClCd: 0.0,
    holeF: 0.0,
  };
}

export function calcLaunchVelocity(rod: RodPhysicsSpec, totalMassG: number): number {
  const r_eff = 0.72 * rod.L_m + 0.65 * rod.L_drop;
  const v_raw = rod.omega_cast * r_eff;
  const ratio = Math.max(0.1, totalMassG / rod.opt_g);
  const eta_load = rod.eta_base * Math.exp(-0.18 * Math.pow(Math.log(ratio), 2));
  const eta_mod = 1.0 + 0.005 * (rod.mod_T - 30.0);
  const inertia = 1.0 / (1.0 + 3.2 * (totalMassG * 1e-3));
  return v_raw * eta_load * eta_mod * inertia;
}

export interface CastSimInput {
  rig: RigPhysicsParams;
  rod: RodPhysicsSpec;
  peSize: number;
  lineType?: LineMaterial;
  spoolDiaMm?: number;
  windSpeed10m?: number;
  /** 바람이 불어가는 방향과 캐스팅 방향 사이의 상대 각도 (deg): 0=순풍, 180=맞바람, 90=우측 횡풍 */
  relativeWindDirDeg?: number;
  thetaDeg?: number;
  tempC?: number;
  pressureHpa?: number;
  humidityPct?: number;
}

export interface CastSimResult {
  v0: number;
  distX: number;
  driftY: number;
  maxZ: number;
  flightTime: number;
}

/**
 * 3D 공중 탄도 RK4 적분 (오정렬 없는 완벽 정렬 Δθ=0 가정)
 */
export function simulateCast3D(input: CastSimInput): CastSimResult {
  const rho_a = calcAirDensity(input.tempC ?? 15, input.pressureHpa ?? 1013.25, input.humidityPct ?? 60);
  const pe = getLineSpec(input.lineType ?? 'PE', input.peSize);
  const rod = input.rod;
  const v0 = calcLaunchVelocity(rod, input.rig.m_g);

  const m = input.rig.m_g * 1e-3;
  const CdA = input.rig.CdA_air * 1e-4;
  const d_line = pe.dMm * 1e-3;
  const lambda = pe.rho * ((Math.PI * d_line * d_line) / 4.0);
  const mu_g = rod.mu_g;
  const spoolScale = input.spoolDiaMm != null && input.spoolDiaMm > 0 ? 46.0 / input.spoolDiaMm : 1.0;
  const T0_spool = (0.002 + 25.0 * d_line) * (1.0 + 4.0 * 0.03) * spoolScale;
  const theta_choke = (10.0 * Math.PI) / 180.0;
  const k_choke = Math.sqrt(20.0 / rod.d_strip_mm);

  const wind10m = input.windSpeed10m ?? 0;
  const phi_w = ((input.relativeWindDirDeg ?? 0) * Math.PI) / 180.0;
  const wx_u = Math.cos(phi_w);
  const wy_u = Math.sin(phi_w);
  const ln10 = Math.log(10.0 / Z0_SEA);

  const windVec = (z: number): [number, number, number] => {
    if (wind10m <= 0) return [0, 0, 0];
    const w_mag = wind10m * (Math.log(Math.max(z, 0.15) / Z0_SEA) / ln10);
    return [w_mag * wx_u, w_mag * wy_u, 0.0];
  };

  const z_rel = rod.h_rel;
  // 실전 캐스팅 탄도 보정: 맞바람이 강할수록 앵글러는 저탄도(사이드/펀치 캐스팅)로 각도를 낮춰
  // 상공 강풍층 체공 시간을 줄임 (무풍 38° -> 맞바람 11m/s+ 시 약 28°, 명시적 thetaDeg 지정 시 그대로 사용)
  const headwindComp = Math.max(0, -wx_u * wind10m);
  const autoThetaDeg = Math.max(28.0, 38.0 - Math.min(10.0, headwindComp * 0.9));
  const th = ((input.thetaDeg ?? autoThetaDeg) * Math.PI) / 180.0;
  const u_rod: [number, number, number] = [Math.cos(th), 0.0, Math.sin(th)];

  let st: [number, number, number, number, number, number, number] = [
    0.0,
    0.0,
    z_rel,
    v0 * Math.cos(th),
    0.0,
    v0 * Math.sin(th),
    0.1,
  ];

  const deriv = (sArr: typeof st): typeof st => {
    const [x, y, z, vx, vy, vz, s] = sArr;
    const w = windVec(z);
    const vrx = vx - w[0];
    const vry = vy - w[1];
    const vrz = vz - w[2];
    const vr_mag = Math.hypot(vrx, vry, vrz);
    const fdr_x = -0.5 * rho_a * CdA * vr_mag * vrx;
    const fdr_y = -0.5 * rho_a * CdA * vr_mag * vry;
    const fdr_z = -0.5 * rho_a * CdA * vr_mag * vrz;

    const rx = x;
    const ry_v = y;
    const rz = z - z_rel;
    const r_mag = Math.hypot(rx, ry_v, rz) + 1e-6;
    const ulx = rx / r_mag;
    const uly = ry_v / r_mag;
    const ulz = rz / r_mag;

    const v_pay = Math.max(0.0, vx * ulx + vy * uly + vz * ulz);
    const dot_ru = Math.max(-1.0, Math.min(1.0, u_rod[0] * ulx + u_rod[1] * uly + u_rod[2] * ulz));
    const d_theta = Math.acos(dot_ru);

    const T_in = T0_spool + (1.2 + 2.5 * k_choke) * lambda * v_pay * v_pay;
    const T_guide =
      T_in * Math.exp(mu_g * (theta_choke + 2.5 * d_theta)) +
      12.0 * mu_g * lambda * v_pay * v_pay * Math.pow(Math.sin(d_theta), 2);

    const z_mid = 0.5 * (z_rel + Math.max(z, 0.1));
    const wm = windVec(z_mid);
    const vlr_x = 0.5 * vx - wm[0];
    const vlr_y = 0.5 * vy - wm[1];
    const vlr_z = 0.5 * vz - wm[2];
    const vt_s = vlr_x * ulx + vlr_y * uly + vlr_z * ulz;
    const vt_x = vt_s * ulx;
    const vt_y = vt_s * uly;
    const vt_z = vt_s * ulz;
    const vn_x = vlr_x - vt_x;
    const vn_y = vlr_y - vt_y;
    const vn_z = vlr_z - vt_z;
    const vn_mag = Math.hypot(vn_x, vn_y, vn_z);

    const fdl_x =
      -0.25 * rho_a * (0.02 * Math.PI * d_line * s * Math.abs(vt_s) * vt_x + 1.15 * d_line * s * vn_mag * vn_x);
    const fdl_y =
      -0.25 * rho_a * (0.02 * Math.PI * d_line * s * Math.abs(vt_s) * vt_y + 1.15 * d_line * s * vn_mag * vn_y);
    const fdl_z =
      -0.25 * rho_a * (0.02 * Math.PI * d_line * s * Math.abs(vt_s) * vt_z + 1.15 * d_line * s * vn_mag * vn_z);

    // 순수 횡풍(캐스팅 평면 직교 성분 wm[1])에 의한 원줄 배부름(Line Belly) 카테너리 인장 역견인력:
    // 순수 맞바람(wy=0)에는 이중 감산을 주지 않고, 옆바람·사선풍 시에만 라인 배부름 역견인 반영
    const wm_cross = Math.abs(wm[1]);
    const T_belly = 0.09 * 0.5 * rho_a * 1.15 * d_line * s * wm_cross * wm_cross;
    const T_total = T_guide + T_belly;

    const mass_eff = m + 0.33 * lambda * s;
    const ax = (fdr_x - T_total * ulx + fdl_x) / mass_eff;
    const ay = (fdr_y - T_total * uly + fdl_y) / mass_eff;
    const az = (-(m + 0.5 * lambda * s) * G + fdr_z - T_total * ulz + fdl_z) / mass_eff;
    return [vx, vy, vz, ax, ay, az, v_pay];
  };

  const dt = 0.01;
  let t = 0.0;
  let max_z = z_rel;
  while (st[2] > 0.0 && t < 15.0) {
    const k1 = deriv(st);
    const k2 = deriv(st.map((v, i) => v + 0.5 * dt * k1[i]) as typeof st);
    const k3 = deriv(st.map((v, i) => v + 0.5 * dt * k2[i]) as typeof st);
    const k4 = deriv(st.map((v, i) => v + dt * k3[i]) as typeof st);
    const ns = st.map((v, i) => v + (dt / 6.0) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])) as typeof st;
    if (ns[2] <= 0.0) {
      const frac = st[2] / (st[2] - ns[2]);
      st = st.map((v, i) => v + frac * (ns[i] - v)) as typeof st;
      t += frac * dt;
      break;
    }
    st = ns;
    t += dt;
    max_z = Math.max(max_z, st[2]);
  }

  return {
    v0,
    distX: Math.max(0, st[0]),
    driftY: st[1],
    maxZ: max_z,
    flightTime: t,
  };
}

export interface SinkSimInput {
  rig: RigPhysicsParams;
  peSize: number;
  lineType?: LineMaterial;
  depthM: number;
  currentSurfMps: number;
  /** 조류가 흘러가는 방향과 캐스팅 방향 사이 각도 (deg): 0=배후류, 90=횡조류, 180=맞조류 */
  relativeCurrDirDeg?: number;
  waterTempC?: number;
  salinityPsu?: number;
}

export interface SinkSimResult {
  reached: boolean;
  maxZ: number;
  bottomTime: number;
  vAvg: number;
  driftDist: number;
  uCrit: number;
  mEffG: number;
}

/**
 * 3D 수중 침강 RK4 적분 (슬랙 프리폴 α_slip = 0.15 전용)
 */
export function simulateSink3D(input: SinkSimInput): SinkSimResult {
  const pe = getLineSpec(input.lineType ?? 'PE', input.peSize);
  const d_line = pe.dMm * 1e-3;
  const m_tot = (input.rig.sink_m_g ?? input.rig.m_g) * 1e-3;
  const V_tot = (input.rig.sink_V_cm3 ?? input.rig.V_cm3) * 1e-6;
  const CdA = (input.rig.sink_CdA_water ?? input.rig.CdA_water) * 1e-4;
  const ClA = CdA * input.rig.ClCd;
  const depth = Math.max(0.5, input.depthM);
  const T_w = input.waterTempC ?? 15;
  const S_psu = input.salinityPsu ?? 34.0;
  const currSurf = Math.max(0, input.currentSurfMps);

  const phi_c = ((input.relativeCurrDirDeg ?? 90) * Math.PI) / 180.0;
  const ucx_u = Math.cos(phi_c);
  const ucy_u = Math.sin(phi_c);

  // 방향성 결합 계수: 횡조류(90°)에서 라인 보잉(Bowing) 최대, 맞조류(180°)에서 수직 항력 완화
  const dirAlphaScale = 1.0 + 0.25 * Math.abs(Math.sin(phi_c)) + 0.15 * Math.cos(phi_c);

  const currVec = (z: number): [number, number, number] => {
    if (currSurf <= 0) return [0, 0, 0];
    const frac = Math.min(1.0, Math.max(0.05, 1.0 - z / Math.max(depth, 0.1)));
    const u_mag = currSurf * Math.pow(frac, 1.0 / 7.0);
    return [u_mag * ucx_u, u_mag * ucy_u, 0.0];
  };

  let st: [number, number, number, number, number, number] = [0.0, 0.0, 0.0, 0.0, 0.0, 0.05];

  const deriv = (sArr: typeof st): typeof st => {
    const [, , z, vx, vy, vz] = sArr;
    const rho_w = calcSeawaterDensity(T_w, S_psu, Math.max(z, 0.0));
    const m_eff = m_tot - rho_w * V_tot;
    const uc = currVec(z);
    const vrx = vx - uc[0];
    const vry = vy - uc[1];
    const vrz = vz - uc[2];
    const vr_mag = Math.hypot(vrx, vry, vrz) + 1e-9;

    const fdx = -0.5 * rho_w * CdA * vr_mag * vrx;
    const fdy = -0.5 * rho_w * CdA * vr_mag * vry;
    const fdz = -0.5 * rho_w * CdA * vr_mag * vrz;

    let flx = 0.0;
    let fly = 0.0;
    let flz = 0.0;
    if (ClA > 0.0 && vr_mag > 1e-4) {
      const vr_h = Math.hypot(vrx, vry);
      const v_total = Math.hypot(vr_h, vrz) + 1e-9;
      const liftMag = 0.5 * rho_w * ClA * vr_mag * vr_mag;
      // 에기(ClCd > 0)는 침강 시 사선 자세로 활공하므로, 무조류(currSurf≈0)에서도 수직 침강 속도(vrz)가
      // 상향 양력(flz)과 전방(-x) 활공 추력(flx)을 유도하도록 모델링
      const effGlideRatio = Math.max(0.45, vr_h / v_total);
      flz = -liftMag * effGlideRatio * 0.55;
      if (currSurf <= 0.01) {
        if (vrz > 1e-4) {
          flx = -liftMag * (vrz / v_total) * 0.45;
        }
      } else if (vr_h > 1e-6) {
        flx = liftMag * (-vrz / v_total) * (vrx / vr_h) * 0.45;
        fly = liftMag * (-vrz / v_total) * (vry / vr_h) * 0.45;
      }
    }

    let fline_z = 0.0;
    if (z > 0.01) {
      const uc_mid = currVec(0.5 * z);
      const uc_mag = Math.hypot(uc_mid[0], uc_mid[1]);
      // 슬랙 프리폴 전용: L_sub = z * 1.15, alpha_slip = 0.15
      const L_sub = z * 1.15;
      const F_z_drag =
        -0.5 *
        rho_w *
        (0.35 * 1.2 * (d_line * L_sub) * (0.5 * vz) * Math.abs(0.5 * vz) +
          0.022 * (Math.PI * d_line * L_sub) * (0.65 * vz) * Math.abs(0.65 * vz));
      const alpha_slip = 0.15 * dirAlphaScale;
      const F_bow_z =
        -0.3 *
        (0.5 * rho_w * 1.2 * d_line * L_sub * Math.pow(alpha_slip * uc_mag, 2)) *
        Math.tanh(vz / 0.03);
      const F_buoy_line = -0.5 * (rho_w - pe.rho) * ((Math.PI * d_line * d_line) / 4.0) * L_sub * G;
      const F_pay = -(0.0018 + (input.rig.holeF || 0.0)) * Math.tanh(vz / 0.05);
      fline_z = F_z_drag + F_bow_z + F_buoy_line + F_pay;
    }

    const mass_in = Math.max(1e-4, m_tot + 0.5 * rho_w * V_tot);
    return [
      vx,
      vy,
      vz,
      (fdx + flx) / mass_in,
      (fdy + fly) / mass_in,
      (m_eff * G + fdz + flz + fline_z) / mass_in,
    ];
  };

  const dt = 0.025;
  let t = 0.0;
  let max_z = 0.0;
  while (st[2] < depth && t < 120.0) {
    const k1 = deriv(st);
    const k2 = deriv(st.map((v, i) => v + 0.5 * dt * k1[i]) as typeof st);
    const k3 = deriv(st.map((v, i) => v + 0.5 * dt * k2[i]) as typeof st);
    const k4 = deriv(st.map((v, i) => v + dt * k3[i]) as typeof st);
    const ns = st.map((v, i) => v + (dt / 6.0) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i])) as typeof st;
    if (ns[2] >= depth) {
      const frac = (depth - st[2]) / Math.max(1e-9, ns[2] - st[2]);
      st = st.map((v, i) => v + frac * (ns[i] - v)) as typeof st;
      t += frac * dt;
      max_z = depth;
      break;
    }
    st = ns;
    t += dt;
    max_z = Math.max(max_z, st[2]);
    if (st[5] <= 0.004 && t > 1.2) {
      break;
    }
  }

  const rho_mid = calcSeawaterDensity(T_w, S_psu, depth * 0.5);
  const m_eff_g = (m_tot - rho_mid * V_tot) * 1000.0;
  const F_eff = Math.max(0.0, (m_tot - rho_mid * V_tot) * G - (0.0018 + (input.rig.holeF || 0.0)));
  // RK4 적분 내부 F_bow_z(L_sub = z * 1.15, alpha_slip = 0.15 * dirAlphaScale)와 대수적으로 일치하는 임계 유속
  const alphaSlip = 0.15 * dirAlphaScale;
  const uCritDenom = 0.3 * 0.5 * rho_mid * 1.2 * d_line * (depth * 1.15) * alphaSlip * alphaSlip;
  const uCrit = uCritDenom > 0 ? Math.sqrt(F_eff / uCritDenom) : 0;
  const reached = max_z >= depth - 0.02;
  const v_avg = max_z / Math.max(t, 1e-6);

  return {
    reached,
    maxZ: max_z,
    bottomTime: t,
    vAvg: v_avg,
    driftDist: Math.hypot(st[0], st[1]),
    uCrit,
    mEffG: m_eff_g,
  };
}
