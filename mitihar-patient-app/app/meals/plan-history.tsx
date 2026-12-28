import React from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { ErrorState } from "../../components/shared";
import { r } from "../../components/MealRow";
import { BackHeader, t } from "../../components/TealTop";
import { longDate } from "../../components/doctorConnection";
import { colors } from "../../constants/theme";
import { QUERY_KEYS } from "../../lib/queryKeys";
import { getPlanHistory } from "../../services/meals";

export default function PlanHistoryScreen() {
  const { data: plans, isFetching, refetch } = useQuery({
    queryKey: QUERY_KEYS.PLAN_HISTORY,
    queryFn: getPlanHistory,
  });

  return (
    <View style={t.root}>
      <BackHeader label="Meals" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={t.top}>
          <Text style={t.title} accessibilityRole="header">Your plans</Text>
          {plans?.length === 0 && <Text style={t.sub}>Each plan your doctor makes will be listed here.</Text>}
        </View>
        <View style={{ paddingTop: 8 }}>
          {plans ? plans.map(plan => (
            <View key={plan.id} style={r.row} accessible>
              <View style={{ flex: 1 }}>
                <Text style={r.title}>Week of {longDate(plan.week_start_date)}</Text>
                <Text style={r.sub}>Made on {longDate(plan.created_at)}</Text>
              </View>
              {plan.is_active && <Text style={r.action}>Current</Text>}
            </View>
          )) : isFetching ? (
            <ActivityIndicator color={colors.teal[700]} style={{ marginVertical: 48 }} />
          ) : (
            <ErrorState message="Your plans didn't load." onRetry={() => refetch()} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}
