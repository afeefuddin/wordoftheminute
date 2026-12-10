package main

import (
	"context"

	"github.com/afeefuddin/wordoftheminute/utils"
)

// currentTally reads this minute's word counts from Redis. Used once at
// startup to seed the broadcaster after a restart.
func currentTally() map[string]int {
	tally := map[string]int{}
	data, err := RedisClient.ZRangeWithScores(context.Background(), utils.ThisMinute(), 0, -1).Result()
	if err != nil {
		return tally
	}
	for _, member := range data {
		if word, ok := member.Member.(string); ok {
			tally[word] = int(member.Score)
		}
	}
	return tally
}
