"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MUSUNWI_KEYWORDS = void 0;
exports.classifyMusunwi = classifyMusunwi;
exports.isPreferredNotice = isPreferredNotice;
/** 무순위/줍줍 판별 키워드 */
exports.MUSUNWI_KEYWORDS = ["무순위", "잔여", "취소후재공급", "임의공급", "줍줍"];
/**
 * 무순위/줍줍 분류기.
 * - source가 "applyhome_remndr"이면 무조건 true (API 자체가 무순위·잔여세대 전용)
 * - 그 외에는 공고명 + 주택형 + 공급유형 텍스트에서 키워드 탐색
 */
function classifyMusunwi(source, housingName, houseType, supplyType = "") {
    if (source === "applyhome_remndr")
        return true;
    const text = `${housingName} ${houseType} ${supplyType}`.replace(/\s/g, "");
    return exports.MUSUNWI_KEYWORDS.some((keyword) => text.includes(keyword));
}
/** LH 공고 중 분양(신혼희망타운 포함) 여부 판별. 임대는 drop. */
function isPreferredNotice(typeFields) {
    if (!typeFields)
        return true;
    if (typeFields.includes("임대"))
        return false;
    const PREFERRED = ["분양", "신혼희망타운", "공공분양", "민간분양"];
    return PREFERRED.some((kw) => typeFields.includes(kw));
}
//# sourceMappingURL=types.js.map