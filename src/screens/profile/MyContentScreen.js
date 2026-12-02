// マイページ › 自分の投稿 — 내 글·댓글·講義評価, 저장한 글, 최근 글 3개 미리보기
import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../../lib/supabase';
import { useMyAccount } from '../../hooks/useMyAccount';
import { getCategoryInfo } from '../../constants/boardCategories';
import { formatTimeAgo } from '../../utils/community';
import PostReactions from '../../components/PostReactions';
import LoadingDots from '../../components/LoadingDots';
import { spacing } from '../../constants/spacing';
import { SettingsScreen, SettingsGroup, SettingsRow } from '../../components/settings/SettingsUI';

export default function MyContentScreen({ navigation }) {
  const { userId } = useMyAccount();
  const [posts, setPosts] = useState(null); // null = 불러오는 중

  useFocusEffect(useCallback(() => {
    if (!userId) return undefined;
    let mounted = true;
    supabase
      .from('posts_v') // 가린 창구 (보안 A1)
      .select('id, title, category, created_at, like_count, post_comments:post_comments_v(count)')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(3)
      .then(({ data }) => mounted && setPosts(data ?? []));
    return () => { mounted = false; };
  }, [userId]));

  return (
    <SettingsScreen title="自分の投稿" navigation={navigation}>
      <SettingsGroup>
        {/* 게시글 수와 무관하게 항상 진입 가능 — 掲示板·コメント·講義評価를 한곳에서 */}
        <SettingsRow label="投稿・コメント・講義評価" hint="自分が書いたものをすべて確認できます" onPress={() => navigation.navigate('MyPosts')} />
        <SettingsRow label="保存した投稿" hint="気になる投稿をいつでも見返せます" onPress={() => navigation.navigate('SavedPosts')} />
      </SettingsGroup>

      {posts === null ? (
        <LoadingDots size={7} style={{ paddingVertical: spacing.xl }} />
      ) : posts.length > 0 && (
        <SettingsGroup title="最近の投稿">
          {posts.map((post) => {
            const cat = getCategoryInfo(post.category);
            return (
              <SettingsRow
                key={post.id}
                onPress={() => navigation.navigate('PostDetail', { postId: post.id })}
                label={post.title}
                labelLines={1}
                accessibilityLabel={post.title}
                right={(
                  <View style={styles.meta}>
                    <PostReactions likeCount={post.like_count ?? 0} commentCount={post.post_comments?.[0]?.count ?? 0} hideZero size={14} />
                  </View>
                )}
                hint={(
                  <Text>
                    <Text style={{ color: cat.textColor, fontWeight: '700' }}>{cat.label}</Text>
                    {`  ${formatTimeAgo(post.created_at)}`}
                  </Text>
                )}
              />
            );
          })}
        </SettingsGroup>
      )}
    </SettingsScreen>
  );
}

const styles = StyleSheet.create({
  meta: { marginLeft: spacing.sm },
});
