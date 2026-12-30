/**
 * @file 内置 Vue 3 Composition API 只读基线片段包。
 * @implementation 提供 <script setup> 单文件组件骨架、watch 清理回调与 computed 派生计算模板，全量带稳定语义 ID 与声明式自动导入。
 * @updated 2026-12-30T05:17:00-08:00
 */
import type { SnippetPackFile } from '../snippet-schema.js';

export const BUILTIN_VUE_SNIPPET_PACK: SnippetPackFile = {
  schemaVersion: 2,
  id: 'vue-snippets',
  name: 'Vue 3 Composition Snippets',
  description: 'Vue 3 <script setup>, reactivity, and watcher templates with official docs.',
  previewLanguage: 'vue',
  languages: ['vue'],
  tags: ['vue', 'composition-api', 'frontend'],
  enabled: true,
  snippets: [
    {
      id: 'vue.sfc-script-setup',
      prefix: ['vsetup', 'vsfc'],
      detail: 'Vue 3 <script setup lang="ts"> SFC',
      category: 'Vue Components',
      whenToUse: 'Scaffold a new Vue 3 single-file component using typed <script setup>.',
      tags: ['vue', 'sfc', 'template'],
      isFileTemplate: true,
      description:
        '标准 Vue 3 Composition API 单文件骨架，内置类型化 defineProps、ref 与 computed。',
      notes: ['defineProps 与 defineEmits 为编译器宏，无需手动 import。'],
      docsUrl: 'https://vuejs.org/api/sfc-script-setup.html',
      body: [
        '<script setup lang="ts">',
        "import { computed, ref } from 'vue';",
        '',
        'const props = defineProps<{ readonly ${1:title}: string }>();',
        'const ${2:count} = ref(${3:0});',
        'const doubled = computed(() => ${2:count}.value * 2);',
        '</script>',
        '',
        '<template>',
        '  <section>',
        '    <h2>{{ props.${1:title} }}</h2>',
        '    <button type="button" @click="${2:count}++">{{ doubled }}</button>',
        '    $0',
        '  </section>',
        '</template>',
      ],
      source: { origin: 'builtin' },
    },
    {
      id: 'vue.watch-cleanup',
      prefix: ['vwatch', 'vwc'],
      detail: 'Vue 3 watch with onCleanup',
      category: 'Reactivity',
      whenToUse: 'Watch a reactive source and cancel in-flight async work via onCleanup.',
      tags: ['vue', 'watch', 'async'],
      description: '侦听响应式数据源，并在下次触发或卸载前通过 onCleanup 中止前一次异步副作用。',
      notes: ['侦听 reactive 对象属性时应传入 getter 函数 () => state.field。'],
      docsUrl: 'https://vuejs.org/guide/essentials/watchers.html',
      previewLanguage: 'ts',
      imports: [{ module: 'vue', named: ['watch'] }],
      body: [
        'watch(',
        '  () => ${1:source.value},',
        '  (nextVal, _prevVal, onCleanup) => {',
        '    const controller = new AbortController();',
        '    onCleanup(() => controller.abort());',
        '    $0',
        '  },',
        '  { immediate: ${2|false,true|} },',
        ');',
      ],
      source: { origin: 'builtin' },
    },
  ],
};
