/**
 * @file 兼容转发 SegmentedRadioGroup 至公共 UI 原语目录。
 * @implementation 仅保留显式薄转发，消除 features 对 app/browser 的反向深引。
 * @updated 2026-12-26T04:18:00-08:00
 */
export {
  SegmentedRadioGroup,
  type SegmentedRadioOption,
} from '@components/ui/segmented-radio-group';
