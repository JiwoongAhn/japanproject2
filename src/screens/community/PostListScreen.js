import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AppTextInput from '../../components/AppTextInput';
import { colors } from '../../constants/colors';
import PostReactions from '../../components/PostReactions';
import { ListSkeleton } from '../../components/Skeleton';
import LoadingDots from '../../components/LoadingDots';
import { spacing, radius, shadow } from '../../constants/spacing';
import { typography } from '../../constants/typography';
import { BOARD_CATEGORIES, getCategoryInfo } from '../../constants/boardCategories';
import { supabase } from '../../lib/supabase';
import { formatTimeAgo } from '../../utils/community';
import { getUniversityInfo } from '../../utils/university';
import { useTabBarScroll } from '../../navigation/TabBarScrollContext';
import { pickHotWithFallback, formatHotTime, HOT_DAYS, HOT_FALLBACK_DAYS } from '../../utils/boardHot';

// 한 번에 로드하는 게시글 수
const PAGE_SIZE = 20;

// 전체 보기 탭 + 카테고리 탭 합치기
const ALL_TABS = [
  { key: 'all', label: '全体', color: colors.textSecondary },
  ...BOARD_CATEGORIES,
];

export default function PostListScreen({ navigation }) {
  const { handleScroll } = useTabBarScroll();
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [searchText, setSearchText] = useState('');
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [universityName, setUniversityName] = useState('');
  const [authorMap, setAuthorMap] = useState({}); // { userId: nickname } 실명 게시 작성자 맵
  const [hotPosts, setHotPosts] = useState([]);   // 「リアルタイム人気」 (최근 7일 반응 상위 2개, 없으면 30일)
  const [hotDays, setHotDays] = useState(HOT_DAYS);

  // 로그인 유저의 대학 이름 가져오기
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user?.email) return;
      setUniversityName(getUniversityInfo(user.email).name);
    });
  }, []);
  // pageRef: 현재 로드된 페이지 (0부터 시작). 렌더링 트리거 없이 관리
  const pageRef = useRef(0);

  // Supabase에서 게시글 불러오기
  // reset=true면 처음부터 다시 로드 (카테고리/검색 변경, 새로고침)
  // silent=true(당겨서 새로고침)면 전체 로딩 화면을 띄우지 않는다 — 목록 위 작은 점만 보이게.
  //   (2026-11-18 수정: 이전엔 작은 점 + 전체 로딩 화면이 겹쳐 애니메이션 2개가 뜨고 목록이 깜빡였다)
  const fetchPosts = useCallback(async ({ reset = false, silent = false } = {}) => {
    if (!universityName) return;

    if (reset) {
      pageRef.current = 0;
    }

    const from = pageRef.current * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    if (reset) {
      if (!silent) setLoading(true);
    } else {
      setLoadingMore(true);
    }

    let query = supabase
      .from('posts_v') // 가린 창구 (보안 A1)
      .select('*, post_comments:post_comments_v(count)')
      .eq('university', universityName)
      .order('created_at', { ascending: false })
      .range(from, to);

    if (selectedCategory !== 'all') {
      query = query.eq('category', selectedCategory);
    }

    const q = searchText.trim();
    if (q) {
      query = query.or(`title.ilike.%${q}%,body.ilike.%${q}%`);
    }

    const { data, error } = await query;

    if (!error && data) {
      setPosts(prev => reset ? data : [...prev, ...data]);
      setHasMore(data.length === PAGE_SIZE);
      pageRef.current += 1;

      // 실명 게시글 작성자 닉네임 — 이번 페이지의 실명 user_id 모아 한 번에 조회
      const realUserIds = [
        ...new Set(data.filter((p) => !p.is_anonymous).map((p) => p.user_id)),
      ];
      if (realUserIds.length > 0) {
        const { data: profilesData } = await supabase
          .from('profiles')
          .select('id, nickname')
          .in('id', realUserIds);
        if (profilesData) {
          const newEntries = {};
          profilesData.forEach((p) => { newEntries[p.id] = p.nickname; });
          // reset이면 맵 초기화 후 새 값, 아니면 기존 맵에 병합
          setAuthorMap((prev) => reset ? newEntries : { ...prev, ...newEntries });
        }
      } else if (reset) {
        setAuthorMap({});
      }
    }

    setLoading(false);
    setLoadingMore(false);
    setRefreshing(false);
  }, [selectedCategory, searchText, universityName]);

  // 게시판 첫 화면 「リアルタイム人気」 — 최근 7일 글을 받아 좋아요+댓글 순으로 고른다 (utils/boardHot)
  //   칩을 고르면 그 게시판 안에서만. 검색 중에는 칸 자체를 숨기므로 부르지 않는다
  const fetchHot = useCallback(async () => {
    if (!universityName || searchText.trim()) return; // 검색 중엔 화면에서 칸을 숨긴다
    let query = supabase
      .from('posts_v') // 가린 창구 (보안 A1)
      .select('*, post_comments:post_comments_v(count)')
      .eq('university', universityName)
      .gte('created_at', new Date(Date.now() - HOT_FALLBACK_DAYS * 86400000).toISOString())
      .order('created_at', { ascending: false })
      .limit(100);
    if (selectedCategory !== 'all') query = query.eq('category', selectedCategory);
    const { data, error } = await query;
    if (error) return;
    const hot = pickHotWithFallback(data);
    setHotPosts(hot.posts);
    setHotDays(hot.days);
  }, [selectedCategory, searchText, universityName]);

  useEffect(() => {
    fetchPosts({ reset: true });
  }, [selectedCategory, searchText, universityName]);

  useEffect(() => {
    fetchHot();
  }, [fetchHot]);

  // 글을 보고 돌아왔을 때 — 목록을 처음부터 다시 그리지 않고(=스크롤 위치 유지),
  // 이미 불러온 범위만 조용히 다시 읽어 좋아요·댓글 수와 새 글을 반영한다 (2026-10-21 사용자 요청)
  //   이전: focus 마다 reset → 전체 로딩 화면 → 목록이 새로 생겨 맨 위로 돌아갔다
  const postsCountRef = useRef(0);
  const authorMapRef = useRef({});
  useEffect(() => {
    postsCountRef.current = posts.length;
    authorMapRef.current = authorMap;
  }, [posts, authorMap]);
  const refreshLoaded = useCallback(async () => {
    if (!universityName || postsCountRef.current === 0) return;
    let query = supabase
      .from('posts_v') // 가린 창구 (보안 A1)
      .select('*, post_comments:post_comments_v(count)')
      .eq('university', universityName)
      .order('created_at', { ascending: false })
      .range(0, Math.max(postsCountRef.current, PAGE_SIZE) - 1);
    if (selectedCategory !== 'all') query = query.eq('category', selectedCategory);
    const q = searchText.trim();
    if (q) query = query.or(`title.ilike.%${q}%,body.ilike.%${q}%`);
    const { data, error } = await query;
    if (error || !data) return;
    setPosts(data);
    pageRef.current = Math.ceil(data.length / PAGE_SIZE);
    const known = new Set(Object.keys(authorMapRef.current));
    const missing = [...new Set(data.filter((p) => !p.is_anonymous).map((p) => p.user_id))]
      .filter((id) => !known.has(id));
    if (missing.length > 0) {
      const { data: profilesData } = await supabase.from('profiles').select('id, nickname').in('id', missing);
      if (profilesData) {
        const add = {};
        profilesData.forEach((p) => { add[p.id] = p.nickname; });
        setAuthorMap((prev) => ({ ...prev, ...add }));
      }
    }
  }, [selectedCategory, searchText, universityName]);

  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => {
      // 처음 진입은 위 useEffect 가 불러온다. 돌아왔을 때만 조용히 갱신
      if (postsCountRef.current > 0) {
        refreshLoaded();
        fetchHot();
      }
    });
    return unsubscribe;
  }, [navigation, refreshLoaded, fetchHot]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchPosts({ reset: true, silent: true });
    fetchHot();
  }, [fetchPosts, fetchHot]);

  const loadMore = useCallback(() => {
    if (!loading && !loadingMore && hasMore && posts.length > 0) {
      fetchPosts({ reset: false });
    }
  }, [fetchPosts, loading, loadingMore, hasMore, posts.length]);

  // 실명 글은 닉네임, 익명 글은 「匿名」
  const authorLabel = (post) => (post.is_anonymous ? '匿名' : (authorMap[post.user_id] ?? '実名'));

  // 「リアルタイム人気」 카드 (목업 https://claude.ai/artifact/QXQ3pjqVznCj7m75Ls57Nq)
  const renderHotCard = (post) => {
    const commentCount = post.post_comments?.[0]?.count ?? 0;
    return (
      <TouchableOpacity
        key={post.id}
        style={styles.hotCard}
        activeOpacity={0.85}
        onPress={() => navigation.navigate('PostDetail', { postId: post.id })}
      >
        <View style={styles.hotMeta}>
          <View style={styles.hotWho}>
            <View style={styles.hotAvatar} />
            <Text style={styles.hotWhoText} numberOfLines={1}>{authorLabel(post)}</Text>
          </View>
          <Text style={styles.hotTime}>{formatHotTime(post.created_at)}</Text>
        </View>
        <Text style={styles.hotTitle} numberOfLines={2}>{post.title}</Text>
        {post.body ? <Text style={styles.hotBody} numberOfLines={2}>{post.body}</Text> : null}
        <View style={styles.hotFoot}>
          <Text style={styles.hotCat}>{getCategoryInfo(post.category).label}</Text>
          <PostReactions likeCount={post.like_count ?? 0} commentCount={commentCount} size={15} />
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>

      {/* ── 헤더 ── */}
      <View style={styles.header}>
        <View>
          {!!universityName && <Text style={styles.headerSubtitle}>{universityName}</Text>}
          <Text style={styles.headerTitle}>掲示板</Text>
        </View>
        <TouchableOpacity
          style={styles.postButton}
          activeOpacity={0.85}
          onPress={() => navigation.navigate('PostCreate')}
        >
          <Text style={styles.postButtonText}>＋ 投稿</Text>
        </TouchableOpacity>
      </View>

      {/* ── 검색 바 ── */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <Text style={styles.searchIcon}>🔍</Text>
          <AppTextInput
            style={styles.searchInput}
            placeholder="投稿を検索..."
            placeholderTextColor={colors.textDisabled}
            value={searchText}
            onChangeText={setSearchText}
            returnKeyType="search"
          />
          {searchText.length > 0 && (
            <TouchableOpacity onPress={() => setSearchText('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.clearButton}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ── 카테고리 칩 (가로 스크롤) ── */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipScroll}
        style={styles.chipBar}
      >
        {ALL_TABS.map((tab) => {
          const active = selectedCategory === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => setSelectedCategory(tab.key)}
              activeOpacity={0.75}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* ── 로딩 중 ── */}
      {loading ? (
        <ListSkeleton />
      ) : (
        <FlatList
          data={posts}
          keyExtractor={(item) => item.id}
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          // 돌아와서 새 글이 위에 추가돼도 보던 글이 밀려나지 않게
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          contentContainerStyle={styles.listContent}
          // 아래로 내리면 다음 글을 자동으로 불러온다 (「もっと見る」 버튼 대신, 목업 ③)
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={
            // OS 기본 스피너는 숨기고(투명), 새로고침 중엔 리스트 상단에 점 애니메이션 표시
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="transparent"
              colors={['transparent']}
            />
          }
          // 화면에 보이는 카드만 렌더(가상화) — 글이 쌓여도 스크롤 끊김 방지
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={11}
          removeClippedSubviews
          // 검색 중일 때만 결과 안내 텍스트를 리스트 상단에 표시
          ListHeaderComponent={
            <>
              {refreshing && (
                <LoadingDots size={7} style={{ paddingVertical: spacing.md }} />
              )}
              {searchText.trim() !== '' ? (
                <Text style={styles.searchResultCount}>
                  「{searchText}」の検索結果
                </Text>
              ) : (
                <>
                  {hotPosts.length > 0 && (
                    <>
                      <View style={styles.sectionRow}>
                        <View style={styles.sectionTitleRow}>
                          <Text style={styles.sectionTitle}>リアルタイム人気</Text>
                          <Text style={styles.hotBadge}>HOT</Text>
                        </View>
                        <Text style={styles.sectionHint}>直近{hotDays}日</Text>
                      </View>
                      <View style={styles.hotList}>{hotPosts.map(renderHotCard)}</View>
                    </>
                  )}
                  {posts.length > 0 && (
                    <View style={styles.sectionRow}>
                      <Text style={styles.sectionTitle}>新着</Text>
                      <Text style={styles.sectionHint}>新しい順</Text>
                    </View>
                  )}
                </>
              )}
            </>
          }
          // 글이 하나도 없을 때 빈 상태 화면
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyEmoji}>{searchText ? '🔍' : '📭'}</Text>
              <Text style={styles.emptyText}>
                {searchText ? '一致する投稿が見つかりません' : 'まだ投稿がないみたい'}
              </Text>
              {!searchText && (
                <Text style={styles.emptySubText}>最初の投稿者になってみよう！</Text>
              )}
            </View>
          }
          // 더 불러오는 중 표시. 아래 여백은 listContent 의 paddingBottom 하나로만 (탭 바가 자기 자리를 따로 차지함)
          ListFooterComponent={
            <>
              {loadingMore && <LoadingDots size={7} style={{ paddingVertical: spacing.lg }} />}
            </>
          }
          renderItem={({ item: post }) => {
            const catInfo = getCategoryInfo(post.category);
            const commentCount = post.post_comments?.[0]?.count ?? 0;
            const hasImage = post.image_urls?.length > 0;
            return (
              <TouchableOpacity
                style={styles.postCard}
                activeOpacity={0.85}
                onPress={() => navigation.navigate('PostDetail', { postId: post.id })}
              >
                <View style={styles.postRow}>
                  <View style={styles.postTextArea}>
                    <View style={styles.postMeta}>
                      <View style={[styles.catBadge, { backgroundColor: catInfo.color + '18' }]}>
                        <Text style={[styles.catBadgeText, { color: catInfo.textColor }]}>{catInfo.label}</Text>
                      </View>
                      <Text style={styles.postAnon} numberOfLines={1}>
                        {authorLabel(post)}
                      </Text>
                      <Text style={styles.postTime}>{formatTimeAgo(post.created_at)}</Text>
                    </View>

                    <Text style={styles.postTitle} numberOfLines={2}>{post.title}</Text>

                    {post.body ? (
                      <Text style={styles.postBody} numberOfLines={1}>{post.body}</Text>
                    ) : null}

                    <PostReactions
                      style={styles.postFooter}
                      likeCount={post.like_count ?? 0}
                      commentCount={commentCount}
                    />
                  </View>

                  {hasImage && (
                    <View style={styles.thumbnailWrapper}>
                      <Image
                        source={{ uri: post.image_urls[0] }}
                        style={styles.thumbnail}
                      />
                      {post.image_urls.length > 1 && (
                        <View style={styles.thumbnailBadge}>
                          <Text style={styles.thumbnailBadgeText}>+{post.image_urls.length - 1}</Text>
                        </View>
                      )}
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },

  // ── 헤더 ────────────────────────────────────
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
    backgroundColor: colors.background,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  headerTitle: {
    ...typography.title2,
    color: colors.textPrimary,
  },
  postButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
  },
  postButtonText: {
    color: colors.white,
    ...typography.captionStrong,
  },

  // ── 검색 바 ──────────────────────────────────
  searchContainer: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.sm,
    ...shadow.soft,
  },
  searchIcon: {
    fontSize: 13,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '400',
    color: colors.textPrimary,
    padding: 0,
    letterSpacing: -0.2,
    textAlignVertical: 'center',
  },
  clearButton: {
    fontSize: 12,
    color: colors.textSecondary,
  },

  // ── 카테고리 칩 ───────────────────────────────
  chipBar: {
    flexGrow: 0,
    height: 52,
    marginBottom: spacing.sm,
  },
  chipScroll: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
  chipActive: {
    backgroundColor: colors.gray900,
  },
  chipText: {
    ...typography.captionStrong,
    lineHeight: 22,
    textAlign: 'center',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.white,
  },

  // ── 검색 결과 카운트 ──────────────────────────
  searchResultCount: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xl,
  },

  // ── 게시글 목록 ───────────────────────────────
  listContent: {
    paddingTop: spacing.xs,
    // 2026-12-09 사용자 요청: 스크롤 끝 회색 빈칸 줄이기 (100+32 → 8)
    paddingBottom: spacing.sm,
  },
  // 새 글 목록 = 흰 바탕에 구분선만 있는 평평한 줄 (목업 ③)
  postCard: {
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },

  // ── 섹션 제목 (リアルタイム人気 / 新着) ───────────
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionTitle: {
    ...typography.bodyStrong,
    color: colors.textPrimary,
  },
  sectionHint: {
    ...typography.small,
    color: colors.textSecondary,
  },
  hotBadge: {
    ...typography.micro,
    fontWeight: '700',
    color: colors.hot,
    backgroundColor: colors.hotSoft,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    overflow: 'hidden',
  },

  // ── リアルタイム人気 카드 ─────────────────────────
  hotList: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm + 2,
    marginBottom: spacing.lg,
  },
  hotCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    gap: spacing.sm,
    ...shadow.soft,
  },
  hotMeta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  hotWho: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexShrink: 1,
  },
  hotAvatar: {
    width: 18,
    height: 18,
    borderRadius: radius.sm,
    backgroundColor: colors.gray200,
  },
  hotWhoText: {
    ...typography.small,
    fontWeight: '600',
    color: colors.gray700,
    flexShrink: 1,
  },
  hotTime: {
    ...typography.small,
    color: colors.textSecondary,
  },
  hotTitle: {
    ...typography.bodyStrong,
    color: colors.textPrimary,
  },
  hotBody: {
    ...typography.caption,
    color: colors.gray700,
  },
  hotFoot: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  hotCat: {
    ...typography.small,
    color: colors.textSecondary,
  },
  postRow: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  postTextArea: {
    flex: 1,
  },
  postMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  catBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  catBadgeText: {
    ...typography.small,
    fontWeight: '700',
  },
  postAnon: {
    ...typography.caption,
    color: colors.textSecondary,
    flexShrink: 1, // 닉네임이 길어도 시간 텍스트를 밀어내지 않고 말줄임 처리
  },
  postTime: {
    ...typography.caption,
    color: colors.textSecondary,
    marginLeft: 'auto',
  },
  postTitle: {
    ...typography.subtitle,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  postBody: {
    ...typography.body2,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  postFooter: {
    flexDirection: 'row',
    gap: spacing.lg,
  },
  reactionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  reactionIcon: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  reactionCount: {
    ...typography.caption,
    color: colors.textSecondary,
  },

  // ── 썸네일 ────────────────────────────────────
  thumbnailWrapper: {
    width: 76,
    height: 76,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.gray100,
    position: 'relative',
  },
  thumbnail: {
    width: '100%',
    height: '100%',
  },
  thumbnailBadge: {
    position: 'absolute',
    right: spacing.xs,
    bottom: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  thumbnailBadgeText: {
    color: colors.white,
    ...typography.micro,
  },

  // ── 더 보기 버튼 ──────────────────────────────
  loadMoreButton: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    marginTop: spacing.xs,
    ...shadow.soft,
  },
  loadMoreText: {
    ...typography.bodyStrong,
    color: colors.primary,
  },

  // ── 빈 상태 ───────────────────────────────────
  emptyState: {
    alignItems: 'center',
    paddingVertical: spacing.huge * 2,
  },
  emptyEmoji: {
    fontSize: 48,
    marginBottom: spacing.lg,
  },
  emptyText: {
    ...typography.subtitle,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  emptySubText: {
    ...typography.body2,
    color: colors.textSecondary,
  },
});
