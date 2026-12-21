(function () {
  var root = document.documentElement;

  // 0. Clean up legacy Hux service workers & stale caches if present
  if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (reg) { reg.unregister(); });
    }).catch(function () {});
  }
  if ('caches' in window && caches.keys) {
    caches.keys().then(function (keys) {
      keys.forEach(function (k) {
        if (k.indexOf('main-') === 0 || k.indexOf('precache') !== -1) {
          caches.delete(k);
        }
      });
    }).catch(function () {});
  }

  // 1. Theme toggle
  var themeBtn = document.getElementById('theme-toggle');
  if (themeBtn) {
    themeBtn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('xh-theme', next); } catch (e) {}
    });
  }

  // 2. Bilingual EN / ZH toggle
  var langBtn = document.getElementById('lang-toggle');
  if (langBtn) {
    langBtn.addEventListener('click', function () {
      var next = root.getAttribute('data-lang') === 'zh' ? 'en' : 'zh';
      root.setAttribute('data-lang', next);
      root.lang = next === 'zh' ? 'zh-CN' : 'en';
      try { localStorage.setItem('xh-lang', next); } catch (e) {}
    });
  }

  // 3. Mobile menu toggle
  var menuBtn = document.getElementById('menu-toggle');
  var nav = document.getElementById('site-nav');
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest('.nav-link') || (!nav.contains(e.target) && !menuBtn.contains(e.target))) {
        nav.classList.remove('open');
        menuBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // 4. Blog page search & tag filter
  var searchInput = document.getElementById('blog-search');
  var filterBtns = document.querySelectorAll('.filter-bar button[data-tag]');
  var postCards = document.querySelectorAll('#blog-list .post-card');
  var emptyState = document.getElementById('blog-empty');

  if (searchInput) {
    var localizeSearch = function () {
      var zh = root.getAttribute('data-lang') === 'zh';
      searchInput.placeholder = zh ? '搜索标题、关键词或标签' : 'Search titles, keywords or tags';
      searchInput.setAttribute('aria-label', zh ? '搜索技术博客' : 'Search blog posts');
    };
    localizeSearch();
    if (langBtn) langBtn.addEventListener('click', localizeSearch);
  }

  if (postCards.length > 0) {
    var activeTag = new URLSearchParams(window.location.search).get('tag') || '';

    if (!Array.from(filterBtns).some(function (btn) { return btn.dataset.tag === activeTag; })) {
      activeTag = '';
    }

    function applyBlogFilter() {
      var q = (searchInput ? searchInput.value : '').trim().toLowerCase();
      var visible = 0;
      postCards.forEach(function (card) {
        var tags = (card.getAttribute('data-tags') || '').split('|');
        var text = (card.getAttribute('data-search') || '').toLowerCase();
        var tagOk = !activeTag || tags.indexOf(activeTag) !== -1;
        var qOk = !q || text.indexOf(q) !== -1;
        var show = tagOk && qOk;
        card.style.display = show ? 'block' : 'none';
        if (show) visible += 1;
      });
      if (emptyState) {
        emptyState.style.display = visible === 0 ? 'block' : 'none';
      }
      filterBtns.forEach(function (b) {
        b.classList.toggle('active', (b.getAttribute('data-tag') || '') === activeTag);
      });
    }

    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeTag = btn.getAttribute('data-tag') || '';
        applyBlogFilter();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', applyBlogFilter);
    }

    applyBlogFilter();
  }

  // 5. Auto-generate Sticky Table of Contents & Code Copy buttons on Post pages
  var postContent = document.getElementById('post-content');
  var tocNav = document.getElementById('post-toc');
  if (postContent && tocNav) {
    var headings = postContent.querySelectorAll('h2, h3');
    if (headings.length === 0) {
      var aside = document.querySelector('.post-toc-aside');
      if (aside) aside.style.display = 'none';
    } else {
      headings.forEach(function (h, idx) {
        if (!h.id) {
          h.id = 'section-' + idx;
        }
        var a = document.createElement('a');
        a.href = '#' + h.id;
        var translations = h.querySelectorAll('span[data-i18n]');
        if (translations.length) {
          translations.forEach(function (label) { a.appendChild(label.cloneNode(true)); });
        } else {
          a.textContent = h.textContent;
        }
        a.className = 'toc-link ' + (h.tagName.toLowerCase() === 'h3' ? 'toc-h3' : 'toc-h2');
        tocNav.appendChild(a);
      });

      var tocLinks = tocNav.querySelectorAll('.toc-link');
      if ('IntersectionObserver' in window) {
        var io = new IntersectionObserver(function (entries) {
          entries.forEach(function (entry) {
            if (entry.isIntersecting) {
              var id = entry.target.id;
              tocLinks.forEach(function (l) {
                l.classList.toggle('active', l.getAttribute('href') === '#' + id);
              });
            }
          });
        }, { rootMargin: '-80px 0px -70% 0px' });
        headings.forEach(function (h) { io.observe(h); });
      }
    }

    // Add Copy button to fenced code blocks
    postContent.querySelectorAll('pre').forEach(function (pre) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-code-btn';
      btn.textContent = 'Copy';
      btn.addEventListener('click', function () {
        var code = pre.querySelector('code');
        var txt = code ? code.innerText : pre.innerText;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(function () {
            btn.textContent = 'Copied';
            setTimeout(function () { btn.textContent = 'Copy'; }, 1600);
          });
        }
      });
      pre.appendChild(btn);
    });
  }
})();
