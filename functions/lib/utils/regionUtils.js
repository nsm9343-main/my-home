"use strict";
/**
 * 지역 매칭 유틸 — 수도권 등 관심 지역 판별
 *
 * '경기' 선택: 경기도 전체 포함 (이천, 여주 등 외곽 포함)
 * '수도권' 선택: 서울·인천 + 경기 서부. 외곽(이천시, 여주시, 가평군, 양평군, 연천군, 포천시) 제외
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.regionMatches = regionMatches;
/** 수도권에서 제외하는 경기 동부/북부 시·군·구 (시/군/구 suffix 포함, 주소 토큰 정확 매칭용) */
const GYEONGGI_EXCLUDED = ["이천시", "여주시", "가평군", "양평군", "연천군", "포천시"];
/**
 * address를 공백으로 분리하여 시/군/구 단위가 제외 목록에 일치하는지 판별.
 * 장호원읍 등은 주소 앞에 '이천시'가 붙으므로 자연스럽게 필터링됨.
 */
function isInGyeonggiExcluded(address) {
    const trimmed = (address ?? "").trim();
    if (!trimmed)
        return false;
    const tokens = trimmed.split(/\s+/);
    return tokens.some((token) => GYEONGGI_EXCLUDED.includes(token));
}
/**
 * 수도권 여부 판별
 * - 서울, 인천: 포함
 * - 경기: address로 시/군/구 파싱 후 제외 목록이면 제외. address 없으면 보수적으로 포함
 */
function isInMetroSeoul(noticeRegion, address) {
    const normalized = (noticeRegion ?? "").replace(/\s/g, "");
    if (normalized.includes("서울") || normalized.includes("인천") || normalized.includes("수도권")) {
        return true;
    }
    if (normalized.includes("경기")) {
        if (address?.trim()) {
            return !isInGyeonggiExcluded(address);
        }
        return true;
    }
    return false;
}
/**
 * targetRegions(사용자 선택)에 noticeRegion이 매칭되는지
 * @param address - 수도권 제외 판별용. 없으면 region이 "경기"일 때 보수적으로 포함
 */
function regionMatches(targetRegions, noticeRegion, address) {
    const normalizedNotice = (noticeRegion ?? "").replace(/\s/g, "");
    return targetRegions.some((region) => {
        const normalizedTarget = (region ?? "").replace(/\s/g, "");
        if (normalizedTarget === "수도권") {
            return isInMetroSeoul(noticeRegion, address);
        }
        if (normalizedTarget === "서울") {
            return normalizedNotice.includes("서울");
        }
        if (normalizedTarget === "제주") {
            return normalizedNotice.includes("제주");
        }
        return normalizedNotice.includes(normalizedTarget);
    });
}
//# sourceMappingURL=regionUtils.js.map