import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Image,
  Modal,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AppTextInput from '../../components/AppTextInput';

// 이미지 뷰어 크기는 모듈 로드 시점의 고정값이 아니라 훅으로 계산한다.
// (아이패드·회전·분할 화면에서 폭이 바뀌면 페이지 넘김 위치가 어긋나기 때문)
import { useConfirm } from '../../hooks/useConfirm';
import { colors } from '../../constants/colors';
import LoadingDots from '../../components/LoadingDots';
import { spacing, radius, shadow } from '../../constants/spacing';
import { typography } from '../../constants/typography';
import { getCategoryInfo } from '../../constants/boardCategories';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../lib/supabase';
import { isBookmarked, addBookmark, removeBookmark } from '../../utils/bookmarks';
import { deleteImagesFromStorage } from '../../utils/imageUpload';
import { findProfanity } from '../../utils/profanity';
import { reportContent, blockAuthor } from '../../utils/moderation';
import LinkifiedText from '../../components/LinkifiedText';

// 시간 경과 표시
function formatTimeAgo(timestamp) {
  const now = new Date();
  const past = new Date(timestamp);
  const diffMs = now - past;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return 'たった今';
  if (diffMins < 60) return `${diffMins}分前`;
  if (diffHours < 24) return `${diffHours}時間前`;
  return `${diffDays}日前`;
}

export default function PostDetailScreen({ navigation, route }) {
  const { confirm, confirmElement } = useConfirm();
  const { postId } = route.params;

  // 이미지 뷰어는 화면 전체를 쓰므로 콘텐츠 제한 폭이 아니라 실제 창 크기를 쓴다
  const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = useWindowDimensions();

  const [post, setPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [liking, setLiking] = useState(false);
  const [liked, setLiked] = useState(false); // 내가 좋아요 눌렀는지
  const [bookmarked, setBookmarked] = useState(false); // 내가 저장(북마크)했는지
  const [bookmarking, setBookmarking] = useState(false);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [likedComments, setLikedComments] = useState({}); // { commentId: true/false }
  const [likingComment, setLikingComment] = useState(null); // 현재 좋아요 처리 중인 댓글 ID
  const [viewerIndex, setViewerIndex] = useState(null); // 풀스크린 이미지 인덱스 (null이면 닫힘)
  const [authorNickname, setAuthorNickname] = useState(null); // 실명 게시 시 작성자 닉네임
  const [commentAuthors, setCommentAuthors] = useState({}); // { userId: nickname } 댓글 작성자 맵
  const scrollViewRef = useRef(null);

  // 게시글 + 댓글 + 내 좋아요 여부 한 번에 불러오기
  const fetchData = useCallback(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) setCurrentUserId(user.id);

    const [postRes, commentsRes, likeRes, commentLikesRes, bookmarkRes] = await Promise.all([
      // 읽기는 「가린 창구」 view — 익명 글의 작성자 ID 는 오지 않고 is_mine·is_post_author 로 판정 (보안 A1)
      supabase.from('posts_v').select('*').eq('id', postId).single(),
      supabase
        .from('post_comments_v')
        .select('*')
        .eq('post_id', postId)
        .order('created_at', { ascending: true }),
      user
        ? supabase.from('post_likes').select('id').eq('post_id', postId).eq('user_id', user.id).maybeSingle()
        : Promise.resolve({ data: null }),
      user
        ? supabase.from('comment_likes').select('comment_id').eq('user_id', user.id)
        : Promise.resolve({ data: [] }),
      user
        ? supabase.from('post_bookmarks').select('id').eq('post_id', postId).eq('user_id', user.id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    if (postRes.data) setPost(postRes.data);
    if (commentsRes.data) setComments(commentsRes.data);
    setLiked(!!likeRes.data);
    setBookmarked(!!bookmarkRes.data);

    // 내가 좋아요한 댓글 ID를 { commentId: true } 형태로 저장
    const likedMap = {};
    (commentLikesRes.data ?? []).forEach(row => {
      likedMap[row.comment_id] = true;
    });
    setLikedComments(likedMap);

    // ── 실명 표시용 닉네임 조회 ──
    // 게시글 작성자 (실명 게시인 경우)
    if (postRes.data && !postRes.data.is_anonymous) {
      const { data: profileData } = await supabase
        .from('profiles')
        .select('nickname')
        .eq('id', postRes.data.user_id)
        .single();
      setAuthorNickname(profileData?.nickname ?? null);
    }

    // 댓글 작성자 (실명 댓글이 있는 경우) — user_id 목록을 한 번에 조회
    const realNameCommentUserIds = [
      ...new Set(
        (commentsRes.data ?? [])
          .filter((c) => !c.is_anonymous)
          .map((c) => c.user_id)
      ),
    ];
    if (realNameCommentUserIds.length > 0) {
      const { data: commentProfilesData } = await supabase
        .from('profiles')
        .select('id, nickname')
        .in('id', realNameCommentUserIds);
      const authorsMap = {};
      (commentProfilesData ?? []).forEach((p) => {
        authorsMap[p.id] = p.nickname;
      });
      setCommentAuthors(authorsMap);
    }

    setLoading(false);
  }, [postId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // 좋아요 토글 (중복 방지: toggle_like RPC)
  const handleLike = async () => {
    if (liking || !post) return;
    setLiking(true);

    const { data: isNowLiked, error } = await supabase.rpc('toggle_like', { post_id: postId });

    if (!error) {
      setLiked(isNowLiked);
      setPost(prev => ({
        ...prev,
        like_count: isNowLiked
          ? (prev.like_count || 0) + 1
          : Math.max((prev.like_count || 0) - 1, 0),
      }));
    }
    setLiking(false);
  };

  // 북마크(관심글 저장) 토글 — 낙관적 업데이트 후 서버 반영
  const handleBookmark = async () => {
    if (bookmarking || !post || !currentUserId) return;
    setBookmarking(true);
    const next = !bookmarked;
    setBookmarked(next); // 낙관적
    const ok = next
      ? await addBookmark(postId, currentUserId)
      : await removeBookmark(postId, currentUserId);
    if (!ok) setBookmarked(!next); // 실패 시 롤백
    setBookmarking(false);
  };

  // 댓글 좋아요 토글
  const handleCommentLike = async (commentId) => {
    if (likingComment === commentId) return;
    setLikingComment(commentId);

    const { data: isNowLiked, error } = await supabase.rpc('toggle_comment_like', { comment_id: commentId });

    if (!error) {
      setLikedComments(prev => ({ ...prev, [commentId]: isNowLiked }));
      setComments(prev => prev.map(c =>
        c.id === commentId
          ? { ...c, like_count: isNowLiked ? (c.like_count || 0) + 1 : Math.max((c.like_count || 0) - 1, 0) }
          : c
      ));
    }
    setLikingComment(null);
  };

  // ··· 메뉴 (내 글: 수정/삭제 / 타인 글: 신고)
  const handleMenu = () => {
    const isMyPost = !!post?.is_mine;
    if (isMyPost) {
      Alert.alert('投稿の管理', '', [
        {
          text: '編集する',
          onPress: () => navigation.navigate('PostEdit', {
            postId: post.id,
            title: post.title,
            body: post.body ?? '',
            imageUrls: post.image_urls ?? [],
          }),
        },
        {
          text: '削除する',
          style: 'destructive',
          onPress: handleDeletePost,
        },
        { text: 'キャンセル', style: 'cancel' },
      ]);
    } else {
      handleReport();
    }
  };

  // 내 게시글 삭제
  const handleDeletePost = () => {
    confirm({
      kind: 'danger',
      title: '投稿を削除しますか？',
      target: post?.title,
      message: '元に戻せません。',
      confirmText: '削除する',
      onConfirm: async () => {
        const { error } = await supabase.from('posts').delete().eq('id', post.id);
        if (error) {
          Alert.alert('エラー', '削除に失敗しました');
        } else {
          // 삭제 성공 후 Storage 이미지도 정리
          if (post.image_urls?.length > 0) {
            await deleteImagesFromStorage(post.image_urls).catch(() => {});
          }
          navigation.goBack();
        }
      },
    });
  };

  // 신고 사유 선택 → onPick(reason)
  const promptReportReason = (onPick) => {
    confirm({
      kind: 'choice',
      icon: 'flag-outline',
      title: '通報する理由を選んでください',
      choices: [
        { text: '侮辱・嫌がらせ', onPress: () => onPick('insult') },
        { text: '暴言・脅迫', onPress: () => onPick('abuse') },
        { text: '誹謗中傷', onPress: () => onPick('defamation') },
      ],
    });
  };

  // 신고 결과 공통 안내
  const notifyReportResult = (r) => {
    if (r.ok) Alert.alert('通報完了', '通報を受け付けました。ありがとうございます。');
    else if (r.already) Alert.alert('通報済み', 'すでに通報しています');
    else if (r.error === 'auth') Alert.alert('エラー', 'ログインが必要です');
    else Alert.alert('エラー', '通報に失敗しました');
  };

  // 작성자 차단 확인 → 성공 시 목록으로 (kind·contentId 로 서버가 작성자를 찾는다)
  const confirmBlockUser = (kind, contentId) => {
    if (!contentId) return;
    confirm({
      kind: 'normal',
      icon: 'person-remove-outline',
      title: 'このユーザーをブロックしますか？',
      message: 'このユーザーの投稿・コメントが表示されなくなります。マイページからいつでも解除できます。',
      confirmText: 'ブロック',
      onConfirm: async () => {
        const r = await blockAuthor(kind, contentId);
        if (r.ok) {
          Alert.alert('ブロックしました');
          navigation.goBack();
        } else {
          Alert.alert('エラー', 'ブロックに失敗しました');
        }
      },
    });
  };

  // 게시글 신고/차단
  const handleReport = () => {
    Alert.alert('投稿', '', [
      { text: '通報する', onPress: () => promptReportReason(async (reason) => {
        notifyReportResult(await reportContent('post_reports', 'post_id', postId, reason));
      }) },
      { text: 'このユーザーをブロック', style: 'destructive', onPress: () => confirmBlockUser('post', post?.id) },
      { text: 'キャンセル', style: 'cancel' },
    ]);
  };

  // 댓글 신고/차단 (타인 댓글)
  const handleCommentMenu = (comment) => {
    Alert.alert('コメント', '', [
      { text: '通報する', onPress: () => promptReportReason(async (reason) => {
        notifyReportResult(await reportContent('comment_reports', 'comment_id', comment.id, reason));
      }) },
      { text: 'このユーザーをブロック', style: 'destructive', onPress: () => confirmBlockUser('post_comment', comment.id) },
      { text: 'キャンセル', style: 'cancel' },
    ]);
  };

  // 댓글 작성
  const handleSubmitComment = async () => {
    if (!commentText.trim() || submitting) return;

    // 금칙어 검사 — 발견 시 작성 차단
    if (findProfanity(commentText)) {
      Alert.alert('コメントできません', '不適切な表現が含まれています。内容を修正してください。');
      return;
    }

    setSubmitting(true);

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      Alert.alert('エラー', 'ログインが必要です');
      setSubmitting(false);
      return;
    }

    const { data, error } = await supabase
      .from('post_comments')
      .insert({
        post_id: postId,
        user_id: user.id,
        body: commentText.trim(),
        is_anonymous: isAnonymous,
      })
      // 작성자 ID 는 돌려받지 않는다 (2단계에서 원래 표의 user_id 읽기를 막아도 깨지지 않게)
      .select('id, post_id, body, is_anonymous, created_at, like_count, is_hidden')
      .single();

    if (error) {
      Alert.alert('エラー', 'コメントの投稿に失敗しました');
    } else {
      // view 와 같은 모양으로 맞춘다 (내 댓글 → 내 ID 는 보여도 된다)
      setComments(prev => [...prev, { ...data, user_id: user.id, is_mine: true, is_post_author: !!post?.is_mine }]);
      setCommentText('');
      // 댓글 작성 후 스크롤 아래로
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
    setSubmitting(false);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <LoadingDots fullscreen />
      </SafeAreaView>
    );
  }

  if (!post) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={styles.backButtonText}>‹</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.emptyState}>
          <Text style={styles.emptyText}>投稿が見つかりません</Text>
        </View>
      </SafeAreaView>
    );
  }

  const catInfo = getCategoryInfo(post.category);

  return (
    <SafeAreaView style={styles.container}>

      {/* ── 헤더 ── */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Text style={styles.backButtonText}>‹</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>投稿</Text>
        <TouchableOpacity onPress={handleMenu} style={styles.reportButton}>
          <Text style={styles.reportButtonText}>···</Text>
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
        keyboardVerticalOffset={0}
      >
        <ScrollView
          ref={scrollViewRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
        >

          {/* ── 게시글 본문 ── */}
          <View style={styles.postCard}>
            {/* 카테고리 + 시간 */}
            <View style={styles.postMeta}>
              <View style={[styles.catBadge, { backgroundColor: catInfo.color + '18' }]}>
                <Text style={[styles.catBadgeText, { color: catInfo.textColor }]}>{catInfo.label}</Text>
              </View>
              <Text style={styles.postAnon}>
                {post.is_anonymous ? '匿名' : (authorNickname ?? '実名')}
              </Text>
              <Text style={styles.postTime}>{formatTimeAgo(post.created_at)}</Text>
            </View>

            {/* 제목 */}
            <Text style={styles.postTitle}>{post.title}</Text>

            {/* 본문 */}
            {post.body ? (
              <LinkifiedText style={styles.postBody}>{post.body}</LinkifiedText>
            ) : null}

            {/* 첨부 이미지 */}
            {post.image_urls && post.image_urls.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.imageRow}
              >
                {post.image_urls.map((url, idx) => (
                  <TouchableOpacity
                    key={idx}
                    activeOpacity={0.9}
                    onPress={() => setViewerIndex(idx)}
                  >
                    <Image source={{ uri: url }} style={styles.attachedImage} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {/* 좋아요 */}
            <View style={styles.postFooter}>
              <TouchableOpacity style={[styles.likeButton, liked && styles.likeButtonActive]} onPress={handleLike} activeOpacity={0.7}>
                <Ionicons name={liked ? 'heart' : 'heart-outline'} size={20} color={liked || (post.like_count || 0) > 0 ? colors.like : colors.reactionIdle} />
                <Text style={[styles.likeCount, (liked || (post.like_count || 0) > 0) && styles.likeCountActive]}>{post.like_count || 0}</Text>
              </TouchableOpacity>
              <View style={styles.commentCountArea}>
                <Ionicons name="chatbubble" size={18} color={comments.length > 0 ? colors.comment : colors.reactionIdle} />
                <Text style={[styles.commentCountText, comments.length === 0 && { color: colors.reactionIdle }]}>{comments.length}</Text>
              </View>

              {/* 관심글 저장(북마크) — 오른쪽 끝 */}
              <TouchableOpacity
                style={[styles.bookmarkButton, bookmarked && styles.bookmarkButtonActive]}
                onPress={handleBookmark}
                activeOpacity={0.7}
                disabled={bookmarking}
              >
                <Ionicons
                  name={bookmarked ? 'bookmark' : 'bookmark-outline'}
                  size={16}
                  color={bookmarked ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.bookmarkText, bookmarked && styles.bookmarkTextActive]}>
                  {bookmarked ? '保存済み' : '保存'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* ── 댓글 목록 ── */}
          <View style={styles.commentsSection}>
            <Text style={styles.commentsLabel}>
              コメント {comments.length > 0 ? `${comments.length}件` : ''}
            </Text>

            {comments.length === 0 ? (
              <View style={styles.emptyComments}>
                <Text style={styles.emptyCommentsText}>まだコメントがありません</Text>
                <Text style={styles.emptyCommentsSubText}>最初のコメントを書いてみよう！</Text>
              </View>
            ) : (
              comments.map((comment, index) => {
                const isCommentLiked = !!likedComments[comment.id];
                return (
                  <View
                    key={comment.id}
                    style={[styles.commentItem, index === 0 && styles.commentItemFirst]}
                  >
                    <View style={styles.commentHeader}>
                      {/* 글쓴이 본인이 단 댓글은 "作成者" 뱃지로 구분 (제3자가 익명이용자와 구별) */}
                      {comment.is_post_author ? (
                        <View style={styles.authorBadge}>
                          <Text style={styles.authorBadgeText}>作成者</Text>
                        </View>
                      ) : (
                        <Text style={styles.commentAuthor} numberOfLines={1}>
                          {comment.is_anonymous
                            ? `匿名${index + 1}`
                            : (commentAuthors[comment.user_id] ?? '実名')}
                        </Text>
                      )}
                      <View style={styles.commentHeaderRight}>
                        <Text style={styles.commentTime}>{formatTimeAgo(comment.created_at)}</Text>
                        {!comment.is_mine && (
                          <TouchableOpacity
                            onPress={() => handleCommentMenu(comment)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            style={styles.commentMore}
                          >
                            <Text style={styles.commentMoreText}>⋯</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                    <LinkifiedText style={styles.commentBody}>{comment.body}</LinkifiedText>
                    {/* 댓글 좋아요 버튼 */}
                    <TouchableOpacity
                      style={styles.commentLikeButton}
                      onPress={() => handleCommentLike(comment.id)}
                      activeOpacity={0.7}
                    >
                      <Ionicons
                        name={isCommentLiked ? 'heart' : 'heart-outline'}
                        size={15}
                        color={isCommentLiked ? colors.like : colors.textDisabled}
                      />
                      {(comment.like_count || 0) > 0 && (
                        <Text style={[styles.commentLikeCount, isCommentLiked && styles.commentLikeCountActive]}>
                          {comment.like_count}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>

          <View style={{ height: 24 }} />
        </ScrollView>

        {/* ── 댓글 입력창 ── */}
        <View style={styles.commentInputArea}>
          {/* 익명 토글 */}
          <TouchableOpacity
            style={styles.anonToggle}
            onPress={() => setIsAnonymous(!isAnonymous)}
            activeOpacity={0.7}
          >
            <View style={[styles.toggleDot, isAnonymous && styles.toggleDotOn]} />
            <Text style={[styles.anonLabel, isAnonymous && styles.anonLabelOn]}>匿名</Text>
          </TouchableOpacity>

          <AppTextInput
            style={styles.commentInput}
            placeholder="コメントを入力..."
            placeholderTextColor={colors.textDisabled}
            value={commentText}
            onChangeText={setCommentText}
            maxLength={200}
            multiline
          />
          <TouchableOpacity
            style={[styles.sendButton, !commentText.trim() && styles.sendButtonDisabled]}
            onPress={handleSubmitComment}
            disabled={!commentText.trim() || submitting}
          >
            {submitting
              ? <LoadingDots size={6} color="#FFFFFF" />
              : <Text style={styles.sendButtonText}>送信</Text>
            }
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* 풀스크린 이미지 뷰어 */}
      <Modal
        visible={viewerIndex !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setViewerIndex(null)}
      >
        <View style={styles.viewerBackdrop}>
          <TouchableOpacity
            style={styles.viewerClose}
            onPress={() => setViewerIndex(null)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Text style={styles.viewerCloseText}>✕</Text>
          </TouchableOpacity>
          {viewerIndex !== null && post?.image_urls?.[viewerIndex] && (
            <ScrollView
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              contentOffset={{ x: viewerIndex * SCREEN_WIDTH, y: 0 }}
            >
              {post.image_urls.map((url, idx) => (
                <View key={idx} style={[styles.viewerPage, { width: SCREEN_WIDTH, height: SCREEN_HEIGHT }]}>
                  <Image
                    source={{ uri: url }}
                    style={{ width: SCREEN_WIDTH, height: SCREEN_HEIGHT * 0.85 }}
                    resizeMode="contain"
                  />
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </Modal>
      {confirmElement}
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.background,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButtonText: {
    fontSize: 28,
    color: colors.textPrimary,
    lineHeight: 32,
  },
  headerTitle: {
    ...typography.subtitle,
    color: colors.textPrimary,
  },
  reportButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportButtonText: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    letterSpacing: 2,
  },

  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },

  // ── 게시글 카드 ──────────────────────────────
  postCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    ...shadow.card,
  },
  postMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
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
  },
  postTime: {
    ...typography.caption,
    color: colors.textSecondary,
    marginLeft: 'auto',
  },
  postTitle: {
    ...typography.title3,
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  postBody: {
    ...typography.body1,
    color: colors.textPrimary,
    marginBottom: spacing.lg,
  },
  imageRow: {
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  attachedImage: {
    width: 240,
    height: 240,
    borderRadius: radius.md,
    backgroundColor: colors.gray100,
  },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.95)',
  },
  viewerClose: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 56 : 24,
    right: spacing.xl,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  viewerCloseText: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '600',
  },
  viewerPage: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  postFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.gray100,
  },
  likeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.gray100,
  },
  likeButtonActive: {
    backgroundColor: colors.dangerSoft,
  },
  likeIcon: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  likeCount: {
    ...typography.caption,
    color: colors.reactionIdle,
  },
  likeCountActive: {
    color: colors.like,
  },
  commentCountArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.sm,
  },
  commentCountIcon: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  commentCountText: {
    ...typography.captionStrong,
    color: colors.comment,
  },
  // 북마크 버튼 (오른쪽 끝)
  bookmarkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 1,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.gray100,
    marginLeft: 'auto',
  },
  bookmarkButtonActive: {
    backgroundColor: colors.primaryLight,
  },
  bookmarkText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  bookmarkTextActive: {
    color: colors.primary,
  },

  // ── 댓글 섹션 ──────────────────────────────
  commentsSection: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    ...shadow.card,
  },
  commentsLabel: {
    ...typography.captionStrong,
    color: colors.textSecondary,
    marginBottom: spacing.md,
  },
  emptyComments: {
    alignItems: 'center',
    paddingVertical: spacing.xxl,
  },
  emptyCommentsText: {
    ...typography.body2,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  emptyCommentsSubText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  commentItem: {
    paddingVertical: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.gray100,
  },
  commentItemFirst: {
    borderTopWidth: 0,
    paddingTop: 0,
  },
  commentHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  commentMore: { paddingHorizontal: 2 },
  commentMoreText: { fontSize: 18, color: colors.textDisabled, lineHeight: 18 },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs + 2,
  },
  commentAuthor: {
    ...typography.captionStrong,
    color: colors.textSecondary,
    flexShrink: 1, // 닉네임이 길어도 시간/메뉴를 밀어내지 않고 말줄임 처리
  },
  // 글쓴이 본인 댓글 표시 뱃지
  authorBadge: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  authorBadgeText: {
    ...typography.small,
    color: colors.primary,
    fontWeight: '700',
  },
  commentTime: {
    ...typography.small,
    color: colors.textSecondary,
  },
  commentBody: {
    ...typography.body2,
    color: colors.textPrimary,
    marginBottom: spacing.xs + 2,
  },
  commentLikeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  commentLikeIcon: {
    fontSize: 13,
    color: colors.textDisabled,
  },
  commentLikeIconActive: {
    color: colors.danger,
  },
  commentLikeCount: {
    ...typography.small,
    color: colors.textDisabled,
  },
  commentLikeCountActive: {
    color: colors.like,
  },

  // ── 댓글 입력창 ────────────────────────────
  commentInputArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.gray100,
  },
  anonToggle: {
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.xs,
  },
  toggleDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: 'transparent',
  },
  toggleDotOn: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  anonLabel: {
    fontSize: 9,
    color: colors.textDisabled,
  },
  anonLabelOn: {
    color: colors.primary,
    fontWeight: '600',
  },
  commentInput: {
    flex: 1,
    ...typography.body2,
    color: colors.textPrimary,
    backgroundColor: colors.gray100,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 1,
    maxHeight: 80,
  },
  sendButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.pill,
    minWidth: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: colors.textDisabled,
  },
  sendButtonText: {
    color: colors.white,
    ...typography.captionStrong,
  },

  // ── 빈 상태 ────────────────────────────────
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    ...typography.body1,
    color: colors.textSecondary,
  },
});
