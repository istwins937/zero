/* 관리 도구(tools/*.html)가 읽는 설정이에요.
   개인홈 화면은 index.html 하나로 돌아가고, 이 파일은 관리 도구만 써요. */
window.SITE_CONFIG = {
  title: 'ZERO × DR.ROSE',
  // 관리 도구가 사진·배너를 올릴 저장소
  github: { owner: 'istwins937', repo: 'zero', branch: 'main' },
  labels: { diary: 'Log', gallery: 'Gallery', banner: 'Banner' },
  // 갤러리 탭 [값, 이름]
  galleryGroups: [['A', 'ALL']],
  gallery: { style: 'grid', ratio: '1/1', columns: 4 },
  perPage: 12
};
