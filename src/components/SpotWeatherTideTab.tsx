import React from 'react';
import { Bell, Clock, ExternalLink, Volume2 } from 'lucide-react';
import { Area, AreaChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { CurrentUnit, FishingSpot, MarineData, TideCurvePoint, TideDayInfo, WindUnit } from '../types';
import type { UiLocale, UiMode } from '../core/config/countryManifest';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { formatDepthSi, formatDistanceSi, formatWeightSi } from '../core/units/siBoundary';
import { t } from '../i18n';
import { findNearestKhoaStation, isOverseasCoordinate } from '../utils/tideService';
import { localizeTideState } from '../utils/tideEngine';
import { classifyRelativeWind, getRelativeWindLabel, resolveCastCenterDeg } from '../utils/spotComparison';
import { formatCurrentVelocity, formatWindSpeed } from '../utils/weatherApi';
import { sendEmergencyEvacuationNotification } from '../utils/nativeBridge';
import { getTackleShortLabel, type TackleRigConfig } from '../utils/tackleCalibration';

export interface SpotWeatherTideTabProps {
  spot: FishingSpot;
  marine: MarineData | null;
  tide: TideDayInfo | null;
  windUnit: WindUnit;
  currentUnit: CurrentUnit;
  uiMode: UiMode;
  uiLocale: UiLocale;
  isEvacAlarmEnabled: boolean;
  currentTime: Date;
  toggleEvacAlarm: () => void;
  tackleConfig: TackleRigConfig;
  khoaDepthRecord: any;
  nearestStationInfo: any;
  timelineOffsetHours: number;
  windyUrl: string;
  currentTidePoint: TideCurvePoint | undefined;
  simWindSpeed: number;
  simWindGust: number;
  simWindDir: number;
  simCurrentVel: number;
  simCurrentDir: number;
  simWaveHeight: number;
  realDepthResult: { realDepthM: number; [key: string]: any };
  selectedCastPhysics: { distanceM: number; flightTimeSec: number; [key: string]: any };
  selectedSinkPhysics: any;
  renderTimelineSimulator: () => React.ReactNode;
}

export const SpotWeatherTideTab: React.FC<SpotWeatherTideTabProps> = ({
  spot,
  marine,
  tide,
  windUnit,
  currentUnit,
  uiMode,
  uiLocale,
  isEvacAlarmEnabled,
  currentTime,
  toggleEvacAlarm,
  tackleConfig,
  khoaDepthRecord,
  nearestStationInfo,
  timelineOffsetHours,
  windyUrl,
  currentTidePoint,
  simWindSpeed,
  simWindGust,
  simWindDir,
  simCurrentVel,
  simCurrentDir,
  simWaveHeight,
  realDepthResult,
  selectedCastPhysics,
  selectedSinkPhysics,
  renderTimelineSimulator,
}) => {
  return (
          <div className="divide-y divide-slate-800/80">
            {/* 통합 안전 경고 배너 (한국 전용: 한국 지역 설정 + 국내 포인트) */}
            {getCachedAppConfig().homeRegion === 'KR' && !isOverseasCoordinate(spot.lat, spot.lng) && (() => {
              const tabWarnings: string[] = [];
              if (simWindSpeed >= 8 || simWindGust >= 13) {
                tabWarnings.push(
                  uiLocale === 'ja'
                    ? `強風・突風注意 (${simWindSpeed.toFixed(1)}m/s, 突風 ${simWindGust.toFixed(1)}m/s)`
                    : uiLocale === 'en'
                      ? `High Wind/Gust Caution (${simWindSpeed.toFixed(1)}m/s, gust ${simWindGust.toFixed(1)}m/s)`
                      : `강풍/돌풍 주의 (${simWindSpeed.toFixed(1)}m/s, 돌풍 ${simWindGust.toFixed(1)}m/s)`
                );
              }
              if (simWaveHeight >= 1.5) {
                tabWarnings.push(
                  uiLocale === 'ja'
                    ? `高波・うねり注意 (${simWaveHeight.toFixed(1)}m)`
                    : uiLocale === 'en'
                      ? `High Wave/Swell Caution (${simWaveHeight.toFixed(1)}m)`
                      : `높은 파고/너울 주의 (${simWaveHeight.toFixed(1)}m)`
                );
              }
              if (simCurrentVel >= 0.9) {
                tabWarnings.push(
                  uiLocale === 'ja'
                    ? `急流・仕掛け流され注意 (${simCurrentVel.toFixed(1)}m/s)`
                    : uiLocale === 'en'
                      ? `Strong Current Caution (${simCurrentVel.toFixed(1)}m/s)`
                      : `급류/채비 쓸림 주의 (${simCurrentVel.toFixed(1)}m/s)`
                );
              }
              const isHazardTerrain = spot.spot_type === 'ROCK' || spot.spot_type === 'SEAWALL' || spot.spot_type === 'BEACH';
              if (isHazardTerrain && tide?.highTides && tide.highTides.length > 0) {
                const nowMinutes = currentTime.getHours() * 60 + currentTime.getMinutes();
                for (const ht of tide.highTides) {
                  const [h, m] = ht.time.split(':').map(Number);
                  const htMinutes = h * 60 + m;
                  const diff = htMinutes - nowMinutes;
                  if (diff > 0 && diff <= 120) {
                    tabWarnings.push(
                      uiLocale === 'ja'
                        ? `満潮(${ht.time})まで${diff}分! 退路確保必須`
                        : uiLocale === 'en'
                          ? `High tide (${ht.time}) in ${diff}m! Check exit route`
                          : `만조(${ht.time}) ${diff}분 전! 퇴로 확보 필수`
                    );
                    break;
                  }
                }
              }
              if (tabWarnings.length === 0) return null;

              return (
                <div className="py-2.5 px-1 text-slate-200 text-xs flex items-start gap-2">
                  <div className="w-5 h-5 rounded-full bg-amber-500 flex items-center justify-center text-slate-950 font-black text-xs shrink-0 mt-0.5">
                    !
                  </div>
                  <div className="flex-1 flex flex-col gap-0.5">
                    <span className="font-extrabold text-amber-300 text-xs">
                      {uiLocale === 'ja' ? '安全注意:' : uiLocale === 'en' ? 'Safety Alert:' : '안전주의:'}
                    </span>
                    <div className="text-xs text-slate-200 font-medium leading-relaxed flex flex-wrap gap-x-2">
                      {tabWarnings.map((w, idx) => (
                        <span key={idx} className="inline-flex items-center">
                          {idx > 0 && <span className="text-amber-400 mr-2">·</span>}
                          {w}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* [항목 1] 갯바위/석축 들물 고립 방지 탈출 골든타임 카운트다운 타이머 & 비프 경보 (한국 전용) */}
            {getCachedAppConfig().homeRegion === 'KR' && !isOverseasCoordinate(spot.lat, spot.lng) && tide && (() => {
              const isHazardTerrain = spot.spot_type === 'ROCK' || spot.spot_type === 'SEAWALL' || spot.spot_type === 'BEACH';
              if (!isHazardTerrain || !tide.lowTides || tide.lowTides.length === 0) return null;
              const now = currentTime;
              const curMins = now.getHours() * 60 + now.getMinutes();

              // 가장 인접한 간조(들물 시작점) 찾기 (조위변화곡선 예측 tide.lowTides와 100% 동기화)
              let nearestLow: { time: string; height: number; diffMinutes: number } | null = null;
              const lowTidesList = tide.lowTides || [];
              for (const lt of lowTidesList) {
                const [lh, lm] = lt.time.split(':').map(Number);
                const lowMins = lh * 60 + lm;
                const diff = curMins - lowMins;
                if (diff >= -60 && diff <= 300) {
                  if (!nearestLow || Math.abs(diff) < Math.abs(nearestLow.diffMinutes)) {
                    nearestLow = { time: lt.time, height: lt.height, diffMinutes: diff };
                  }
                }
              }

              if (!nearestLow) return null;

              const isFloodStarted = nearestLow.diffMinutes >= 0;
              const elapsedMinutes = Math.max(0, nearestLow.diffMinutes);
              const safeWindowMinutes = 90; // 간조 후 90분 이내 철수 권장
              const remainingMinutes = safeWindowMinutes - elapsedMinutes;

              const isDanger = isFloodStarted && remainingMinutes <= 0;
              const isCaution = isFloodStarted && remainingMinutes > 0 && remainingMinutes <= 30;
              const isSafe = isFloodStarted && remainingMinutes > 30;

              return (
                <div
                  className={`py-2.5 px-1 text-xs space-y-2 transition-all ${
                    isDanger || isCaution
                      ? 'text-slate-100'
                      : 'text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 font-bold">
                      {isDanger || isCaution ? (
                        <div className="w-5 h-5 rounded-full bg-amber-500 flex items-center justify-center text-slate-950 font-black text-xs shrink-0">
                          !
                        </div>
                      ) : (
                        <Clock size={16} className="text-emerald-400" />
                      )}
                      <span className={isDanger || isCaution ? 'text-amber-300 text-sm font-extrabold' : 'text-emerald-300'}>
                        {isDanger
                          ? '🚨 [갯바위 침수 고립 위험] 즉시 철수하십시오!'
                          : isCaution
                          ? '⚠️ [들물 탈출 골든타임 임박] 안전 철수 준비'
                          : isSafe
                          ? '⏱️ 갯바위 들물 탈출 골든타임 카운트다운'
                          : '🌊 [간조 임박] 들물 안전 계획'}
                      </span>
                    </div>

                    {/* Phase 3: 비프/사이렌 경보음 토글 및 비상 알람 테스트 버튼 */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          sendEmergencyEvacuationNotification(
                            '🚨 [긴급 대피 훈련] 들물 퇴로 침수 경보',
                            '테스트 경보: 갯바위 하산로가 침수되기 전 즉시 고지대로 대피하십시오!',
                            true
                          );
                        }}
                        className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-[10px] flex items-center gap-1 font-bold transition active:scale-95"
                        title="로컬 알림 + 사이렌 + 햅틱 비상 경보 테스트"
                      >
                        <Volume2 size={12} className="text-amber-400" />
                        <span>비상 알람 테스트</span>
                      </button>
                      <button
                        type="button"
                        onClick={toggleEvacAlarm}
                        className={`px-2.5 py-1 rounded-lg border text-[10px] flex items-center gap-1 font-bold transition active:scale-95 ${
                          isEvacAlarmEnabled
                            ? 'bg-amber-500 text-slate-950 border-amber-400'
                            : 'bg-[#0F172A] text-slate-300 border-slate-700/60 hover:text-white'
                        }`}
                        title="들물 안전 실시간 감시 및 비상 알림 토글"
                      >
                        <Bell size={12} className={isEvacAlarmEnabled ? 'text-slate-950' : 'text-slate-400'} />
                        <span>{isEvacAlarmEnabled ? '안전 감시 가동중' : '들물 감시 켜기'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-slate-700/60">
                    <div>
                      <span className="text-slate-400">기준 간조: </span>
                      <strong className="text-emerald-300 font-mono">{nearestLow.time}</strong>
                      <span className="text-slate-400"> ({nearestLow.height}cm)</span>
                      {isFloodStarted ? (
                        <span className="text-slate-400 ml-1.5">
                          · 들물 <strong className="text-amber-300 font-mono">{elapsedMinutes}분</strong> 경과
                        </span>
                      ) : (
                        <span className="text-slate-400 ml-1.5">
                          · 간조까지 <strong className="text-emerald-300 font-mono">{Math.abs(nearestLow.diffMinutes)}분</strong> 전
                        </span>
                      )}
                    </div>

                    <div className="text-right">
                      {isFloodStarted ? (
                        remainingMinutes > 0 ? (
                          <span className="font-bold text-amber-300">
                            탈출 잔여: <span className="text-sm font-mono text-white">{remainingMinutes}분</span>
                          </span>
                        ) : (
                          <span className="font-bold text-amber-400">
                            골든타임 초과 (+{Math.abs(remainingMinutes)}분)
                          </span>
                        )
                      ) : (
                        <span className="text-emerald-300 font-bold">간조 후 90분 골든타임 예정</span>
                      )}
                    </div>
                  </div>

                  <p className="text-[10px] text-slate-300 leading-snug">
                    {isDanger
                      ? '⚠️ 바닷물이 갯바위 하산로나 낮은 진입로를 이미 삼켰을 수 있습니다. 테트라포드나 갯바위에 서 있지 말고 해경(119/122)에 구조를 요청하거나 즉시 고지대로 대피하세요.'
                      : isCaution
                      ? '💡 갯바위는 간조 후 1시간 30분이 지나면 발목 이상 물이 차올라 짐을 챙기기 어려워집니다. 지금 즉시 낚싯대를 접고 철수하십시오.'
                      : '💡 서해/남해 갯바위는 들물 시작 시 퇴로가 가장 먼저 잠깁니다. 안전을 위해 간조 후 90분 이내에 반드시 육지로 철수하세요.'}
                  </p>
                </div>
              );
            })()}

            {/* [국립해양조사원 KHOA 공식 연동] 조위 그래픽 곡선 및 물때표 */}
            {tide && (() => {
              const nearestStation = findNearestKhoaStation(spot.lat, spot.lng);

              interface TideScheduleItem {
                type: 'HIGH' | 'LOW' | 'SUNRISE' | 'SUNSET';
                typeLabel: string;
                time: string;
                minutes: number;
                height?: number;
                diff?: number;
              }

              // [정합성 동기화] 뒤쪽 조위변화곡선 예측(-6h ~ +36h)과 100% 일치하도록 tide.highTides / tide.lowTides 동기화 사용
              const rawExtremums: { type: 'HIGH' | 'LOW'; time: string; height: number; minutes: number; diff?: number }[] = [
                ...(tide.highTides || []).map((h) => {
                  const [hh, mm] = h.time.split(':').map(Number);
                  return { type: 'HIGH' as const, time: h.time, height: h.height, minutes: (hh || 0) * 60 + (mm || 0) };
                }),
                ...(tide.lowTides || []).map((l) => {
                  const [hh, mm] = l.time.split(':').map(Number);
                  return { type: 'LOW' as const, time: l.time, height: l.height, minutes: (hh || 0) * 60 + (mm || 0) };
                }),
              ];

              rawExtremums.sort((a, b) => a.minutes - b.minutes);

              // 조위차 계산 (이전/이후 반대 극값과의 높이 차이)
              for (let i = 0; i < rawExtremums.length; i++) {
                const ev = rawExtremums[i];
                if (ev.diff !== undefined) continue;
                let prevOpp: typeof ev | null = null;
                for (let j = i - 1; j >= 0; j--) {
                  if (rawExtremums[j].type !== ev.type) {
                    prevOpp = rawExtremums[j];
                    break;
                  }
                }
                if (!prevOpp) {
                  for (let j = i + 1; j < rawExtremums.length; j++) {
                    if (rawExtremums[j].type !== ev.type) {
                      prevOpp = rawExtremums[j];
                      break;
                    }
                  }
                }
                ev.diff = prevOpp ? Math.abs(ev.height - prevOpp.height) : 20;
              }

              const scheduleItems: TideScheduleItem[] = [
                ...rawExtremums.map((e) => ({
                  type: e.type,
                  typeLabel: e.type === 'HIGH' ? '만조' : '간조',
                  time: e.time,
                  minutes: e.minutes,
                  height: e.height,
                  diff: e.diff,
                })),
              ];

              if (tide.sunrise) {
                const [hh, mm] = tide.sunrise.split(':').map(Number);
                scheduleItems.push({
                  type: 'SUNRISE',
                  typeLabel: '일출',
                  time: tide.sunrise,
                  minutes: (hh || 0) * 60 + (mm || 0),
                });
              }

              if (tide.sunset) {
                const [hh, mm] = tide.sunset.split(':').map(Number);
                scheduleItems.push({
                  type: 'SUNSET',
                  typeLabel: '일몰',
                  time: tide.sunset,
                  minutes: (hh || 0) * 60 + (mm || 0),
                });
              }

              scheduleItems.sort((a, b) => a.minutes - b.minutes);

              // 24시간 그래픽 조위 곡선 (SVG 좌표 산출: width 320, height 70)
              const svgW = 320;
              const svgH = 70;
              const allHeights = rawExtremums.map((e) => e.height);
              const minH = allHeights.length ? Math.min(...allHeights) - 15 : 0;
              const maxH = allHeights.length ? Math.max(...allHeights) + 20 : 100;
              const rangeH = Math.max(20, maxH - minH);

              // [정합성 동기화] 뒤쪽 조위변화곡선 예측(-6h ~ +36h)의 당일 00:00~24:00 연속 시계열(hourly72Curve/hourlyCurve)을 100% 동일하게 직접 렌더링
              const curvePoints: { x: number; y: number; hour: number }[] = [];
              for (let hr = 0; hr <= 24; hr++) {
                const x = (hr / 24) * svgW;
                // 당일 0~24시간의 시간대별 정확한 조위 취득 (마스터 시계열 기반 100% 동기화)
                const targetPt = tide.hourlyCurve?.[hr] ?? tide.hourly72Curve?.[hr];
                let estHeight = targetPt?.height;
                if (estHeight === undefined) {
                  if (rawExtremums.length >= 2) {
                    const targetMins = hr * 60;
                    const firstEv = rawExtremums[0];
                    const phase = ((targetMins - firstEv.minutes) / 745.2) * 2 * Math.PI;
                    const amp = (maxH - minH) / 2;
                    const mid = minH + amp;
                    estHeight = firstEv.type === 'HIGH' ? mid + amp * Math.cos(phase) : mid - amp * Math.cos(phase);
                  } else {
                    estHeight = (minH + maxH) / 2;
                  }
                }
                const y = svgH - 12 - ((estHeight - minH) / rangeH) * (svgH - 24);
                curvePoints.push({ x, y: Math.max(10, Math.min(svgH - 6, y)), hour: hr });
              }

              const pathD = curvePoints.reduce((acc, pt, idx) => {
                return idx === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`;
              }, '');
              const areaD = `${pathD} L ${svgW} ${svgH} L 0 ${svgH} Z`;

              const nowMinutes = currentTime.getHours() * 60 + currentTime.getMinutes();
              const nowX = Math.min(svgW - 2, Math.max(2, (nowMinutes / 1440) * svgW));

              const displayMulText = tide.mulText;
              const displayLunarDate = tide.lunarDateStr;
              const curPredictPoint = (tide.curve36 || []).find((c) => c.isCurrent);
              const displayCurrentHeight = curPredictPoint?.height ?? currentTidePoint?.height;

              return (
                <div className="py-2.5 px-1 space-y-2.5">
                  {/* 1행: 물때 명칭 & 음력 & 국립해양조사원 관측소 & 현재 조위 (앞 아이콘 생략) */}
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-base sm:text-lg text-emerald-300">{displayMulText}</span>
                      <span className="text-xs sm:text-sm text-slate-300 font-medium">({displayLunarDate})</span>
                      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-[#0F172A] text-slate-300 border border-slate-700/60 font-medium">
                        {isOverseasCoordinate(spot.lat, spot.lng)
                          ? (uiLocale === 'ja' ? 'グローバル潮位 (Open-Meteo)' : uiLocale === 'en' ? 'Global Tide (Open-Meteo)' : '글로벌 조위 (Open-Meteo)')
                          : `국립해양조사원 ${nearestStation.station.name} 관측소 (${nearestStation.distanceKm}km)`}
                      </span>
                    </div>
                    {displayCurrentHeight !== undefined && (
                      <div className="text-xs sm:text-sm text-emerald-300 font-mono font-bold bg-[#0F172A] border border-emerald-500/35 px-2.5 py-1 rounded-xl flex items-center gap-1.5">
                        <span className="text-slate-400 font-sans font-normal text-xs">
                          {uiLocale === 'ja' ? '現在:' : uiLocale === 'en' ? 'Now:' : '현재:'}
                        </span>
                        <span className="text-white font-extrabold">{displayCurrentHeight}cm</span>
                        {currentTidePoint?.stateText && (
                          <span className="text-emerald-300 font-sans text-xs">
                            ({localizeTideState(currentTidePoint.stateText, uiLocale)})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* 2행: 24시간 실시간 조위 곡선 그래픽 (바다타임 표준 그래픽 시각화) */}
                  <div className="relative overflow-hidden rounded-xl border border-slate-700/50 bg-[#0F172A] p-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono mb-1 px-1">
                      <span>00:00</span>
                      <span className="text-emerald-300 font-sans font-semibold">
                        {uiLocale === 'ja' ? '24時間 潮位グラフ' : uiLocale === 'en' ? '24h Tide Chart' : '24시간 연속 조위 변화 곡선'}
                      </span>
                      <span>24:00</span>
                    </div>
                    <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-16 overflow-visible">
                      <defs>
                        <linearGradient id="tideGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#10b981" stopOpacity="0.40" />
                          <stop offset="100%" stopColor="#10b981" stopOpacity="0.03" />
                        </linearGradient>
                      </defs>
                      {/* 수위 영역 그래디언트 채우기 */}
                      <path d={areaD} fill="url(#tideGrad)" />
                      {/* 수위 조석 곡선 */}
                      <path d={pathD} fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" />

                      {/* 만조/간조 극점 그래픽 핀 & 텍스트 */}
                      {rawExtremums.map((ev, idx) => {
                        const px = (ev.minutes / 1440) * svgW;
                        const py = svgH - 12 - ((ev.height - minH) / rangeH) * (svgH - 24);
                        const isHigh = ev.type === 'HIGH';
                        return (
                          <g key={idx}>
                            <circle
                              cx={px}
                              cy={py}
                              r={isHigh ? 3.5 : 3}
                              fill={isHigh ? '#f59e0b' : '#34d399'}
                              stroke="#0f172a"
                              strokeWidth="1.5"
                            />
                            <text
                              x={px}
                              y={isHigh ? Math.max(10, py - 6) : Math.min(svgH - 2, py + 11)}
                              fill={isHigh ? '#fbbf24' : '#34d399'}
                              fontSize="8.5"
                              fontWeight="bold"
                              textAnchor="middle"
                              className="font-mono"
                            >
                              {ev.time} ({ev.height}cm)
                            </text>
                          </g>
                        );
                      })}

                      {/* 현재 시각 버티컬 인디케이터 라인 */}
                      <line
                        x1={nowX}
                        y1="4"
                        x2={nowX}
                        y2={svgH}
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                        strokeDasharray="2 2"
                      />
                      <circle cx={nowX} cy="5" r="2.5" fill="#f59e0b" />
                    </svg>
                  </div>

                  {/* 3행: 물때 & 태양 이벤트 시간표 (박스/아이콘 제거하여 한 줄 유지) */}
                  <div className="overflow-hidden rounded-xl border border-slate-700/50 bg-[#0F172A]">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 bg-[#1E293B]/60 text-[10px] text-slate-400 font-semibold">
                          <th className="py-1 px-2.5 w-14 text-center">{uiLocale === 'ja' ? '時刻' : uiLocale === 'en' ? 'Time' : '시간'}</th>
                          <th className="py-1 px-2.5 w-14 text-center">{uiLocale === 'ja' ? '区分' : uiLocale === 'en' ? 'Type' : '구분'}</th>
                          <th className="py-1 px-2.5 text-right">{uiLocale === 'ja' ? '潮位 (変化)' : uiLocale === 'en' ? 'Tide (Delta)' : '조위 (수위 변화)'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70 font-mono">
                        {scheduleItems.map((item, idx) => {
                          const isHigh = item.type === 'HIGH';
                          const isLow = item.type === 'LOW';
                          const isSunrise = item.type === 'SUNRISE';
                          const isSunset = item.type === 'SUNSET';

                          return (
                            <tr
                              key={idx}
                              className="transition-colors hover:bg-[#1E293B]/50"
                            >
                              <td className="py-1 px-2.5 text-center font-bold text-slate-200 text-[11px] whitespace-nowrap">
                                {item.time}
                              </td>
                              <td className="py-1 px-2.5 text-center whitespace-nowrap">
                                {isHigh && (
                                  <span className="font-bold text-amber-400 text-[11px]">{uiLocale === 'ja' ? '満潮' : uiLocale === 'en' ? 'High' : '만조'}</span>
                                )}
                                {isLow && (
                                  <span className="font-bold text-emerald-400 text-[11px]">{uiLocale === 'ja' ? '干潮' : uiLocale === 'en' ? 'Low' : '간조'}</span>
                                )}
                                {isSunrise && (
                                  <span className="font-medium text-slate-300 text-[11px]">{uiLocale === 'ja' ? '日の出' : uiLocale === 'en' ? 'Sunrise' : '일출'}</span>
                                )}
                                {isSunset && (
                                  <span className="font-medium text-slate-400 text-[11px]">{uiLocale === 'ja' ? '日の入り' : uiLocale === 'en' ? 'Sunset' : '일몰'}</span>
                                )}
                              </td>
                              <td className="py-1 px-2.5 text-right whitespace-nowrap">
                                {item.height !== undefined ? (
                                  <span className="inline-flex items-center justify-end gap-1">
                                    <span className="font-extrabold text-white text-[11px]">
                                      {item.height}cm
                                    </span>
                                    <span
                                      className={`text-[10px] font-semibold ${
                                        isHigh ? 'text-amber-400' : 'text-emerald-400'
                                      }`}
                                    >
                                      ({isHigh ? '+' : '-'}{item.diff}cm)
                                    </span>
                                  </span>
                                ) : (
                                  <span className="text-slate-600 font-sans text-[11px]">-</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            {/* 풍속·조류·파고 위험 수준 판정 및 48시간 시뮬레이터 (Expert 전용; Basic에서는 Windy.com만 유지) */}
            {uiMode === 'expert' && (() => {
              const isWindDanger = simWindSpeed >= 9.5 || simWindGust >= 13.0;
              const isWindWarning = !isWindDanger && simWindSpeed >= 6.5;

              const isCurrentDanger = simCurrentVel >= 0.9;
              const isCurrentWarning = !isCurrentDanger && simCurrentVel >= 0.6;

              const isWaveDanger = simWaveHeight >= 1.8;
              const isWaveWarning = !isWaveDanger && simWaveHeight >= 1.2;

              return (
                <>
                  {/* 48시간 미래 환경 타임라인 시뮬레이터 (제어부이므로 카드 유지) */}
                  <div className="py-2">
                  <div className="p-[10px] bg-[#1E293B] border border-slate-700/60 rounded-[16px] space-y-2">
                    {renderTimelineSimulator()}
                  </div>
                  </div>

                  {/* 실시간/예측 환경 1x3 플랫 그리드 (바람, 조류, 파고·주기) */}
                  {(() => {
                    const castCenter = resolveCastCenterDeg(spot);
                    const { windClass } = classifyRelativeWind(castCenter, simWindDir);
                    const hasCastArc = castCenter !== null;
                    const relWindLabel = hasCastArc ? getRelativeWindLabel(windClass, uiLocale) : '';
                    const currentStateLabel =
                      simCurrentVel > 0.8
                        ? (uiLocale === 'ja' ? '急流' : uiLocale === 'en' ? 'Strong' : '급류')
                        : simCurrentVel > 0.5
                          ? (uiLocale === 'ja' ? '本流' : uiLocale === 'en' ? 'Steady' : '본류')
                          : simCurrentVel > 0.2
                            ? (uiLocale === 'ja' ? '緩やか' : uiLocale === 'en' ? 'Mild' : '완만')
                            : (uiLocale === 'ja' ? '潮止まり・弱流' : uiLocale === 'en' ? 'Slack/Weak' : '정조·약류');

                    return (
                      <div className="grid grid-cols-3 divide-x divide-slate-800/80 py-2.5 text-xs">
                        {/* 박스1: 풍향 화살표(상대풍향), 풍속(돌풍) */}
                        <div className="pr-2">
                          <div className="flex items-center justify-between text-[10px] text-slate-400 leading-tight">
                            <span className="flex items-center gap-0.5">
                              <span
                                className="inline-flex items-center justify-center w-3.5 h-3.5 text-slate-300 font-bold text-xs"
                                style={{ transform: `rotate(${simWindDir}deg)` }}
                              >
                                ↓
                              </span>
                              <span>{uiLocale === 'ja' ? '風' : uiLocale === 'en' ? 'Wind' : '바람'}</span>
                            </span>
                            {relWindLabel && (
                              <span className={`px-1 rounded text-[9px] font-semibold ${
                                windClass === 'TAILWIND'
                                  ? 'text-emerald-300 bg-emerald-500/15'
                                  : 'text-amber-300 bg-amber-500/15'
                              }`}>
                                {relWindLabel}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-baseline gap-1 truncate">
                            <span className={`text-xs font-bold ${isWindDanger || isWindWarning ? 'text-amber-300' : 'text-slate-100'}`}>
                              {formatWindSpeed(simWindSpeed, windUnit)}
                            </span>
                            <span className="text-[10px] text-slate-400 truncate">
                              ({formatWindSpeed(simWindGust, windUnit)})
                            </span>
                          </div>
                        </div>

                        {/* 박스2: 조류 화살표, 조류 속도 (정조/약류 등) */}
                        <div className="px-2">
                          <div className="flex items-center justify-between text-[10px] text-slate-400 leading-tight">
                            <span className="flex items-center gap-0.5">
                              <span
                                className="inline-flex items-center justify-center w-3.5 h-3.5 text-emerald-400 font-bold text-xs"
                                style={{ transform: `rotate(${simCurrentDir}deg)` }}
                              >
                                ↑
                              </span>
                              <span>{uiLocale === 'ja' ? '潮流' : uiLocale === 'en' ? 'Current' : '조류'}</span>
                            </span>
                            <span className={`text-[9px] font-semibold ${isCurrentDanger || isCurrentWarning ? 'text-amber-300' : 'text-emerald-400'}`}>
                              {currentStateLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 text-xs font-bold text-emerald-300 truncate">
                            {formatCurrentVelocity(simCurrentVel, currentUnit)}
                          </div>
                        </div>

                        {/* 박스3: 파고, 파고 주기 */}
                        <div className="pl-2">
                          <div className="text-[10px] text-slate-400 leading-tight">
                            {uiLocale === 'ja' ? '波高・周期' : uiLocale === 'en' ? 'Wave · Period' : '파고·주기'}
                          </div>
                          <div className="mt-0.5 flex items-baseline justify-between gap-1 truncate">
                            <span className={`text-xs font-bold ${isWaveDanger || isWaveWarning ? 'text-amber-300' : 'text-slate-100'}`}>
                              {formatDepthSi(simWaveHeight)}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {marine?.wavePeriod ? `${marine.wavePeriod}${uiLocale === 'ja' ? '秒' : uiLocale === 'en' ? 's' : '초'}` : '-'}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* 2-1. [KHOA 연동] 수심 및 안착시간 (채비 비거리 예측과 동일 지표, 플랫) */}
                  <div className="py-2.5 px-1 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-xs text-slate-100 shrink-0">
                          {uiLocale === 'ja' ? '水深・着底時間' : uiLocale === 'en' ? 'Depth & Sink Time' : '수심 및 안착시간'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-[#1E293B] text-emerald-300 border border-slate-700/60 shrink-0">
                          {formatWeightSi(tackleConfig.totalWeightGrams ?? tackleConfig.weightGrams, undefined, uiLocale)}
                        </span>
                        <span className="text-[10px] text-slate-400 truncate">
                          {getTackleShortLabel(tackleConfig, uiLocale)}
                        </span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 shrink-0">
                        {isOverseasCoordinate(spot.lat, spot.lng)
                          ? (uiLocale === 'ja' ? 'グローバル・推定' : uiLocale === 'en' ? 'Global · Est.' : '글로벌 · 추정')
                          : khoaDepthRecord
                          ? `KHOA · ${nearestStationInfo.station.name}`
                          : `추정 · ${nearestStationInfo.station.name}`}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
                        <span className="text-slate-300">
                          {t('tackle.cast', undefined, uiLocale)} <strong className="text-emerald-300 font-bold">{formatDistanceSi(selectedCastPhysics.distanceM)}</strong>
                          <span className="text-slate-400"> ({formatWeightSi(tackleConfig.totalWeightGrams ?? tackleConfig.weightGrams, undefined, uiLocale)})</span>
                        </span>
                        <span className="text-slate-300">
                          {t('tackle.depth', undefined, uiLocale)} <strong className="text-slate-100 font-bold">{realDepthResult.isExposed ? (uiLocale === 'ja' ? '干出(0)' : uiLocale === 'en' ? 'Dry(0)' : '간출(0)') : formatDepthSi(realDepthResult.realDepthM)}</strong>
                        </span>
                        <span className="text-slate-300">
                          {t('tackle.current', undefined, uiLocale)} <strong className="text-emerald-300 font-bold">{formatCurrentVelocity(simCurrentVel, currentUnit)}</strong>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 pt-1 border-t border-slate-800/80">
                        <span className="text-slate-300 whitespace-nowrap">
                          {t('tackle.splash', undefined, uiLocale)} <strong className="text-sky-300 font-bold">{selectedCastPhysics.flightTimeSec}{uiLocale === 'ja' ? '秒' : uiLocale === 'en' ? 's' : '초'}</strong>
                        </span>
                        <span className="text-slate-300 whitespace-nowrap">
                          {t('tackle.bottom', undefined, uiLocale)} <strong className="text-emerald-300 font-bold">{selectedSinkPhysics.fallTimeSec}{uiLocale === 'ja' ? '秒' : uiLocale === 'en' ? 's' : '초'}</strong>
                        </span>
                        <span className="text-slate-300 whitespace-nowrap">
                          {t('tackle.sinkRate', undefined, uiLocale)} <strong className="text-slate-100 font-bold">{Math.round(selectedSinkPhysics.effSinkSpeedMps * 100)}cm/s</strong>
                        </span>
                        {selectedSinkPhysics.driftDistanceM > 0.3 && (
                          <span className="text-slate-300">
                            {t('tackle.drift', undefined, uiLocale)} <strong className="text-emerald-300 font-bold">+{formatDepthSi(selectedSinkPhysics.driftDistanceM)}</strong>
                          </span>
                        )}
                      </div>
                      {selectedSinkPhysics.canReachBottom === false && (
                        <div className="text-[11px] text-amber-300 font-semibold pt-0.5">
                          {uiLocale === 'ja'
                            ? `流され過大 · ${selectedSinkPhysics.recommendedMinWeightG}g+ 増量推奨`
                            : uiLocale === 'en'
                              ? `Excess drift · ${selectedSinkPhysics.recommendedMinWeightG}g+ recommended`
                              : `흘림 과도 · ${selectedSinkPhysics.recommendedMinWeightG}g+ 증량 권장`}
                        </div>
                      )}
                    </div>

                    {realDepthResult.isExposed && (
                      <div className="text-[10px] text-amber-300 bg-amber-500/10 p-1.5 rounded-lg border border-amber-500/35">
                        {realDepthResult.statusText}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}

            {/* 3. [제안 6] 현재 시각 기준 연속 조위 변화 곡선 (-6h ~ +36h, Expert 전용) */}
            {uiMode === 'expert' && tide && (
              <div className="py-2.5 px-1 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-slate-100">
                    {uiLocale === 'ja'
                      ? '潮位カーブ (-6h ~ +36h 予測)'
                      : uiLocale === 'en'
                        ? 'Tide Curve (-6h ~ +36h Forecast)'
                        : '조위 변화 곡선 (-6h ~ +36h 실시간 예측)'}
                  </span>
                </div>

                {/* 그래프 본체: 스크롤 없이 가로 100% 반응형으로 채움 */}
                <div className="w-full h-56 pt-1 rounded-xl bg-[#0F172A] border border-slate-700/50">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={200}>
                    <AreaChart
                      data={tide.curve36 || tide.hourly72Curve || tide.hourlyCurve}
                      margin={{ top: 18, right: 10, left: -22, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="tideGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#10b981" stopOpacity={0.45} />
                          <stop offset="95%" stopColor="#10b981" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>

                      {/* 황금 피딩 타임 영역 시각화 */}
                      {tide.feedingTimes?.map((f, fIdx) => {
                        if (!f.startDisplayTime || !f.endDisplayTime) return null;
                        return (
                          <ReferenceArea
                            key={`feed-zone-${fIdx}`}
                            x1={f.startDisplayTime}
                            x2={f.endDisplayTime}
                            fill="#10b981"
                            fillOpacity={0.14}
                            stroke="#10b981"
                            strokeOpacity={0.45}
                            strokeDasharray="2 2"
                          />
                        );
                      })}

                      <XAxis
                        dataKey="displayTime"
                        stroke="#64748b"
                        fontSize={9}
                        tickLine={false}
                        interval={5}
                        tickFormatter={(val: string) => {
                          if (uiLocale === 'ko' || typeof val !== 'string') return val;
                          return val
                            .replace(/^오늘/, uiLocale === 'ja' ? '今日' : 'Today')
                            .replace(/^내일/, uiLocale === 'ja' ? '明日' : 'Tmrw')
                            .replace(/^모레/, uiLocale === 'ja' ? '明後日' : 'D+2');
                        }}
                      />
                      <YAxis stroke="#64748b" fontSize={9} tickLine={false} unit="cm" domain={['auto', 'auto']} />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload as TideCurvePoint;
                            const diffStr = typeof data.tideDiff === 'number'
                              ? ` (${data.tideDiff > 0 ? `+${data.tideDiff}` : data.tideDiff}cm)`
                              : '';
                            return (
                              <div className="bg-[#0F172A] border border-slate-700 p-2.5 rounded-xl text-xs shadow-2xl">
                                <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-1 font-bold mb-1">
                                  <span className="text-emerald-300">
                                    {data.dayLabel && (
                                      <span className="mr-1 text-slate-400">
                                        [
                                        {data.dayLabel === '내일'
                                          ? (uiLocale === 'ja' ? '明日' : uiLocale === 'en' ? 'Tmrw' : '내일')
                                          : data.dayLabel === '모레'
                                            ? (uiLocale === 'ja' ? '明後日' : uiLocale === 'en' ? 'D+2' : '모레')
                                            : data.dayLabel === '오늘'
                                              ? (uiLocale === 'ja' ? '今日' : uiLocale === 'en' ? 'Today' : '오늘')
                                              : data.dayLabel}
                                        ]
                                      </span>
                                    )}
                                    {data.timeStr}
                                  </span>
                                  {data.isCurrent && (
                                    <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[9px] font-bold">
                                      {uiLocale === 'ja' ? '現在' : uiLocale === 'en' ? 'Now' : '현재'}
                                    </span>
                                  )}
                                </div>
                                <div className="font-mono text-sm font-bold text-white">
                                  {localizeTideState(data.stateText, uiLocale)} {data.height}cm{diffStr}
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />

                      {/* 현재 시각 및 실시간 환경 슬라이더(+Xh) 연동 세로 가이드라인 */}
                      {(() => {
                        const curve = tide.curve36 || tide.hourly72Curve || tide.hourlyCurve || [];
                        const curIdx = curve.findIndex((c) => c.isCurrent);
                        const curPoint = curIdx >= 0 ? curve[curIdx] : null;
                        const simIdx =
                          timelineOffsetHours > 0 && curIdx >= 0
                            ? Math.min(curve.length - 1, curIdx + timelineOffsetHours)
                            : -1;
                        const simPoint = simIdx >= 0 && simIdx !== curIdx ? curve[simIdx] : null;
                        return (
                          <>
                            {curPoint && (
                              <ReferenceLine
                                x={curPoint.displayTime}
                                stroke="#34d399"
                                strokeWidth={timelineOffsetHours === 0 ? 2 : 1.5}
                                strokeDasharray="3 3"
                                label={{
                                  value: `${uiLocale === 'ja' ? '現在' : uiLocale === 'en' ? 'Now' : '현재'} (${curPoint.height}cm)`,
                                  position: 'top',
                                  fill: '#34d399',
                                  fontSize: 10,
                                  fontWeight: 'bold',
                                }}
                              />
                            )}
                            {simPoint && (
                              <ReferenceLine
                                x={simPoint.displayTime}
                                stroke="#fbbf24"
                                strokeWidth={2.2}
                                strokeDasharray="4 2"
                                label={{
                                  value: `+${timelineOffsetHours}h (${simPoint.height}cm)`,
                                  position: 'insideTopRight',
                                  fill: '#fcd34d',
                                  fontSize: 10,
                                  fontWeight: 'bold',
                                }}
                              />
                            )}
                          </>
                        );
                      })()}

                      <Area
                        type="monotone"
                        dataKey="height"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#tideGradient)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* 4. 예상 입질 기회 테이블 (일자 D+0/D+1 · 시간 · 이유, Expert 전용) */}
            {uiMode === 'expert' && tide?.feedingTimes && tide.feedingTimes.length > 0 && (
              <div className="py-2.5 px-1 space-y-1.5">
                <div className="text-xs font-bold text-emerald-300">
                  <span>{uiLocale === 'ja' ? '予想時合 (フィーディング)' : uiLocale === 'en' ? 'Expected Bite Windows' : '예상 입질 기회'}</span>
                </div>
                <div className="overflow-hidden rounded-xl border border-slate-700/50 bg-[#0F172A]">
                  <table className="w-full text-[11px] text-left border-collapse">
                    <thead>
                      <tr className="bg-[#1E293B]/60 border-b border-slate-800 text-[10px] text-slate-400">
                        <th className="py-1 px-2 w-12 text-center">{uiLocale === 'ja' ? '日付' : uiLocale === 'en' ? 'Day' : '일자'}</th>
                        <th className="py-1 px-2 w-32">{uiLocale === 'ja' ? '時間帯' : uiLocale === 'en' ? 'Window' : '시간'}</th>
                        <th className="py-1 px-2">{uiLocale === 'ja' ? '理由' : uiLocale === 'en' ? 'Reason' : '이유'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {tide.feedingTimes.map((f, idx) => {
                        const dCode =
                          f.dayLabel === '내일' ? 'D+1' : f.dayLabel === '모레' ? 'D+2' : 'D+0';
                        const pureTime = f.timeRange.replace(/^\((오늘|내일|모레|今日|明日|明後日|Today|Tmrw|D\+2)\)\s*/, '').trim();
                        const tideParenMatch = pureTime.match(/\((만조|간조|満潮|干潮|High|Low)\)\s*$/);
                        const timeOnly = pureTime.replace(/\s*\((만조|간조|満潮|干潮|High|Low)\)\s*$/, '').trim();
                        const rawTideWord = tideParenMatch?.[1];
                        const tideSubLabel = rawTideWord
                          ? `(${rawTideWord === '만조' || rawTideWord === '満潮' || rawTideWord === 'High'
                              ? (uiLocale === 'ja' ? '満潮' : uiLocale === 'en' ? 'High' : '만조')
                              : (uiLocale === 'ja' ? '干潮' : uiLocale === 'en' ? 'Low' : '간조')})`
                          : null;
                        const cleanReason = f.reason.replace(/[^\w\sㄱ-힣\u3040-\u30ff\u4e00-\u9faf.,·~()\-/&]/g, '').trim();
                        return (
                          <tr key={idx} className="hover:bg-emerald-500/10">
                            <td className="py-1.5 px-2 text-center font-mono font-bold text-emerald-300 whitespace-nowrap align-top">
                              {dCode}
                            </td>
                            <td className="py-1.5 px-2 font-mono text-slate-200 whitespace-nowrap align-top">
                              <div>{timeOnly}</div>
                              {tideSubLabel && (
                                <div className="text-[10px] font-sans font-semibold text-amber-300 mt-0.5">
                                  {tideSubLabel}
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-2 text-slate-400 align-top">
                              {cleanReason || f.reason}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 5. Windy 상시 노출 (요구사항 7) */}
            <div className="py-2.5 px-1 space-y-2">
              <div className="flex items-center justify-end">
                <a
                  href={windyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[11px] text-emerald-300 flex items-center gap-1 font-bold transition"
                >
                  <span>{uiLocale === 'ja' ? 'Windyを別窓で開く' : uiLocale === 'en' ? 'Open Windy' : 'windy 새창 열기'}</span>
                  <ExternalLink size={10} />
                </a>
              </div>

              <div className="relative w-full h-52 rounded-xl overflow-hidden border border-slate-700/50 bg-[#0F172A]">
                <iframe
                  title="Windy Map"
                  src={`https://embed.windy.com/embed2.html?lat=${spot.lat}&lon=${spot.lng}&detailLat=${spot.lat}&detailLon=${spot.lng}&width=400&height=200&zoom=11&level=surface&overlay=wind&product=ecmwf&menu=&message=&marker=true&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=m%2Fs&metricTemp=%C2%B0C&radarRange=-1`}
                  className="w-full h-full border-0"
                />
              </div>
            </div>
          </div>
  );
};
