import React, { useState } from 'react';
import { ActivityIndicator, View, Text, Platform, useWindowDimensions } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider, useAuth } from './src/AuthContext';
import { COLORS, paperTheme } from './src/theme';
import { UiProvider } from './src/ui';
import { linking } from './src/linking';
import { usePushNotifications } from './src/pushNotifications';

import AppHeader from './src/components/shell/AppHeader';
import Sidebar from './src/components/Sidebar';
import MobileTabBar from './src/components/MobileTabBar';
import NotificationCenter from './src/components/NotificationCenter';

import LoginScreen from './src/screens/LoginScreen';
import HomeScreen from './src/screens/HomeScreen';

import MaterialListScreen from './src/screens/material/MaterialListScreen';
import MaterialDetailScreen from './src/screens/material/MaterialDetailScreen';
import VendorListScreen from './src/screens/vendor/VendorListScreen';
import VendorDetailScreen from './src/screens/vendor/VendorDetailScreen';
import AccountListScreen from './src/screens/users/AccountListScreen';
import UserEditScreen from './src/screens/users/UserEditScreen';
import RoleEditScreen from './src/screens/users/RoleEditScreen';
import StockListScreen from './src/screens/stock/StockListScreen';
import ProductListScreen from './src/screens/product/ProductListScreen';
import GramListScreen from './src/screens/gram/GramListScreen';
import MeshListScreen from './src/screens/mesh/MeshListScreen';
import TermsListScreen from './src/screens/terms/TermsListScreen';
import RecipeListScreen from './src/screens/recipe/RecipeListScreen';
import BatchListScreen from './src/screens/batch/BatchListScreen';
import BatchDetailScreen from './src/screens/batch/BatchDetailScreen';
import FilteringListScreen from './src/screens/filtering/FilteringListScreen';
import RoastingListScreen from './src/screens/roasting/RoastingListScreen';
import GrindingListScreen from './src/screens/grinding/GrindingListScreen';
import MachineListScreen from './src/screens/machine/MachineListScreen';
import MachineQrScreen from './src/screens/machine/MachineQrScreen';
import BlendingListScreen from './src/screens/production/BlendingListScreen';
import PackingListScreen from './src/screens/production/PackingListScreen';
import BundlingListScreen from './src/screens/production/BundlingListScreen';
import BundleSizeListScreen from './src/screens/production/BundleSizeListScreen';
import JobWorkHubScreen from './src/screens/jobwork/JobWorkHubScreen';
import SemiyaProcessScreen from './src/screens/jobwork/SemiyaProcessScreen';
import LabTestListScreen from './src/screens/lab/LabTestListScreen';
import PostGrindingLabTestScreen from './src/screens/lab/PostGrindingLabTestScreen';
import MoistureTestScreen from './src/screens/lab/MoistureTestScreen';

import PreBatchScreen from './src/screens/production/PreBatchScreen';
import LabConfigScreen from './src/screens/lab/LabConfigScreen';
import TrackingBoardScreen from './src/screens/tracking/TrackingBoardScreen';
import TrackingDetailScreen from './src/screens/tracking/TrackingDetailScreen';
import ProcessLossScreen from './src/screens/tracking/ProcessLossScreen';
import OverviewListScreen from './src/screens/overview/OverviewListScreen';
import OverviewMaterialScreen from './src/screens/overview/OverviewMaterialScreen';
import OverviewBatchScreen from './src/screens/overview/OverviewBatchScreen';
import WastageScreen from './src/screens/wastage/WastageScreen';

import IndentListScreen from './src/screens/purchase/IndentListScreen';
import IndentDetailScreen from './src/screens/purchase/IndentDetailScreen';
import QuotationListScreen from './src/screens/purchase/QuotationListScreen';
import PurchaseOrderListScreen from './src/screens/purchase/PurchaseOrderListScreen';
import PurchaseOrderDetailScreen from './src/screens/purchase/PurchaseOrderDetailScreen';
import GrnListScreen from './src/screens/purchase/GrnListScreen';
import PhysicalQcPanel from './src/components/purchase/PhysicalQcPanel';
import PaymentListScreen from './src/screens/purchase/PaymentListScreen';
import DirectPackingScreen from './src/screens/production/DirectPackingScreen';
import PurchaseReportScreen from './src/screens/purchase/PurchaseReportScreen';

import CustomerListScreen from './src/screens/sales/CustomerListScreen';
import CustomerDetailScreen from './src/screens/sales/CustomerDetailScreen';
import SalesOrderListScreen from './src/screens/sales/SalesOrderListScreen';
import SalesOrderDetailScreen from './src/screens/sales/SalesOrderDetailScreen';
import OrderTrackingScreen from './src/screens/sales/OrderTrackingScreen';

import ProductionRequestListScreen from './src/screens/sales/ProductionRequestListScreen';
import ProductionRequestDetailScreen from './src/screens/sales/ProductionRequestDetailScreen';
import InvoiceListScreen from './src/screens/sales/InvoiceListScreen';
import InvoiceDetailScreen from './src/screens/sales/InvoiceDetailScreen';
import ReceiptListScreen from './src/screens/sales/ReceiptListScreen';
import FinishedGoodsScreen from './src/screens/sales/FinishedGoodsScreen';
import SalesDashboardScreen from './src/screens/sales/SalesDashboardScreen';
import ReturnListScreen from './src/screens/sales/ReturnListScreen';
import ReturnDetailScreen from './src/screens/sales/ReturnDetailScreen';
import DispatchListScreen from './src/screens/sales/DispatchListScreen';
import DispatchDetailScreen from './src/screens/sales/DispatchDetailScreen';

import StallDashboardScreen from './src/screens/stall/StallDashboardScreen';
import StallListScreen from './src/screens/stall/StallListScreen';
import StallDetailScreen from './src/screens/stall/StallDetailScreen';
import StallReturnListScreen from './src/screens/stall/StallReturnListScreen';
import StallReportsScreen from './src/screens/stall/StallReportsScreen';

import BusinessReportScreen from './src/screens/reports/BusinessReportScreen';
import OrderDispatchReportScreen from './src/screens/reports/OrderDispatchReportScreen';
import StockFlowReportScreen from './src/screens/reports/StockFlowReportScreen';
import FactoryDashboardScreen from './src/screens/reports/FactoryDashboardScreen';
import RawLabTestListScreen from './src/screens/lab/RawLabTestListScreen';
import AsafoetidaProcessScreen from './src/screens/jobwork/AsafoetidaProcessScreen';

const Stack = createNativeStackNavigator();
const navRef = createNavigationContainerRef();

// Web: Inter (text) + Plus Jakarta Sans (headings). Falls back to the system font when offline.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('aravai-fonts')) {
  const pre = document.createElement('link');
  pre.rel = 'preconnect'; pre.href = 'https://fonts.gstatic.com'; pre.crossOrigin = 'anonymous';
  const link = document.createElement('link');
  link.id = 'aravai-fonts'; link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap';
  document.head.appendChild(pre); document.head.appendChild(link);
  const css = document.createElement('style');
  css.textContent = `body{background:${COLORS.bg};-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}
    ::selection{background:${COLORS.primary100}}
    *{scrollbar-width:thin;scrollbar-color:#CFC7BE transparent}
    *::-webkit-scrollbar{width:10px;height:10px}*::-webkit-scrollbar-thumb{background:#D6CEC5;border-radius:10px;border:3px solid transparent;background-clip:content-box}
    input,textarea{font-family:Inter,'Segoe UI',system-ui,sans-serif}`;
  document.head.appendChild(css);
}

const headerOpts = {
  header: (props) => <AppHeader {...props} />,
  contentStyle: { backgroundColor: COLORS.bg },
  animation: 'slide_from_right',
};

function Root() {
  const { user, loading } = useAuth();
  const { width } = useWindowDimensions();
  const [route, setRoute] = useState('Home');
  usePushNotifications(user, navRef); // must stay above the early returns

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }
  if (!user) return <LoginScreen />;

  const syncRoute = () => setRoute(navRef.getCurrentRoute()?.name || 'Home');

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: COLORS.bg }}>
      <StatusBar style="dark" />
      <NotificationCenter navRef={navRef} route={route} />
      {width >= 900 && <Sidebar navRef={navRef} current={route} />}

      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flex: 1 }}>
          <NavigationContainer ref={navRef} linking={linking} onReady={syncRoute} onStateChange={syncRoute}>
            <Stack.Navigator screenOptions={headerOpts}>
              <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />

              {/* Masters */}
              <Stack.Screen name="MaterialList" component={MaterialListScreen} options={{ title: 'Material Master' }} />
              <Stack.Screen name="MaterialDetail" component={MaterialDetailScreen} options={{ title: 'Material Details' }} />
              <Stack.Screen name="VendorList" component={VendorListScreen} options={{ title: 'Vendor Master' }} />
              <Stack.Screen name="VendorDetail" component={VendorDetailScreen} options={{ title: 'Vendor Details' }} />
              <Stack.Screen name="StockList" component={StockListScreen} options={{ title: 'Material Stock' }} />
              <Stack.Screen name="ProductList" component={ProductListScreen} options={{ title: 'Products & MRP' }} />
              <Stack.Screen name="GramList" component={GramListScreen} options={{ title: 'Grams' }} />
              <Stack.Screen name="MeshList" component={MeshListScreen} options={{ title: 'Mesh Size' }} />
              <Stack.Screen name="TermsList" component={TermsListScreen} options={{ title: 'Terms & Conditions' }} />
              <Stack.Screen name="RecipeList" component={RecipeListScreen} options={{ title: 'Recipes' }} />

              {/* Production */}
              <Stack.Screen name="BatchList" component={BatchListScreen} options={{ title: 'Batches' }} />
              <Stack.Screen name="BatchDetail" component={BatchDetailScreen} options={{ title: 'Batch' }} />
              <Stack.Screen name="FilteringList" component={FilteringListScreen} options={{ title: 'Filtering' }} />
              <Stack.Screen name="RoastingList" component={RoastingListScreen} options={{ title: 'Roasting' }} />
              <Stack.Screen name="GrindingList" component={GrindingListScreen} options={{ title: 'Grinding' }} />
              <Stack.Screen name="BlendingList" component={BlendingListScreen} options={{ title: 'Blending' }} />
              <Stack.Screen name="PackingList" component={PackingListScreen} options={{ title: 'Packing' }} />
              <Stack.Screen name="BundlingList" component={BundlingListScreen} options={{ title: 'Bundling' }} />
              <Stack.Screen name="BundleSizeList" component={BundleSizeListScreen} options={{ title: 'Bundle Sizes' }} />
              <Stack.Screen name="JobWorkHub" component={JobWorkHubScreen} options={{ title: 'Packing & Job Work' }} />
              <Stack.Screen name="SemiyaProcess" component={SemiyaProcessScreen} options={{ title: 'Semiya Process' }} />
              <Stack.Screen name="MachineList" component={MachineListScreen} options={{ title: 'Machines' }} />
              <Stack.Screen name="MachineQr" component={MachineQrScreen} options={{ title: 'Machine' }} />
              <Stack.Screen name="WastageList" component={WastageScreen} options={{ title: 'Wastage & Fill Report' }} />

              {/* Quality and tracking */}
              <Stack.Screen name="PreBatchList" component={PreBatchScreen} options={{ title: 'Pre Batching Lab Test' }} />
              <Stack.Screen name="MoistureTestList" component={MoistureTestScreen} options={{ title: 'Moisture Test' }} />
              <Stack.Screen name="PostGrindingLabTestList" component={PostGrindingLabTestScreen} options={{ title: 'Post Grinding Lab Test' }} />
              <Stack.Screen name="LabTestList" component={LabTestListScreen} options={{ title: 'Lab Testing & QC' }} />
              <Stack.Screen name="LabConfigList" component={LabConfigScreen} options={{ title: 'Lab Test Configuration' }} />
              <Stack.Screen name="TrackingList" component={TrackingBoardScreen} options={{ title: 'Batch Tracking' }} />
              <Stack.Screen name="TrackingDetail" component={TrackingDetailScreen} options={{ title: 'Batch Timeline' }} />
              <Stack.Screen name="ProcessLossList" component={ProcessLossScreen} options={{ title: 'Process Yield & Loss' }} />
              <Stack.Screen name="OverviewList" component={OverviewListScreen} options={{ title: 'Material Overview' }} />
              <Stack.Screen name="OverviewMaterial" component={OverviewMaterialScreen} options={{ title: 'Material Trace' }} />
              <Stack.Screen name="OverviewBatch" component={OverviewBatchScreen} options={{ title: 'Batch Materials' }} />

              {/* Purchase */}
              <Stack.Screen name="IndentList" component={IndentListScreen} options={{ title: 'Indents' }} />
              <Stack.Screen name="IndentDetail" component={IndentDetailScreen} options={{ title: 'Indent' }} />
              <Stack.Screen name="QuotationList" component={QuotationListScreen} options={{ title: 'Quotations' }} />
              <Stack.Screen name="PurchaseOrderList" component={PurchaseOrderListScreen} options={{ title: 'Purchase Orders' }} />
              <Stack.Screen name="PurchaseOrderDetail" component={PurchaseOrderDetailScreen} options={{ title: 'Purchase Order' }} />
              <Stack.Screen name="GrnList" component={GrnListScreen} options={{ title: 'Goods Receipt (GRN)' }} />
                            <Stack.Screen name="RawLabTestList" component={RawLabTestListScreen} options={{ title: 'Raw Material Lab Test' }} />
              <Stack.Screen name="QualityCheck" component={PhysicalQcPanel} options={{ title: 'Quality Check' }} />
              <Stack.Screen name="PaymentList" component={PaymentListScreen} options={{ title: 'Vendor Payments' }} />
              <Stack.Screen name="PurchaseReport" component={PurchaseReportScreen} options={{ title: 'Purchase Reports' }} />

              {/* Sales */}
              <Stack.Screen name="SalesDashboard" component={SalesDashboardScreen} options={{ title: 'Sales Dashboard' }} />
              <Stack.Screen name="CustomerList" component={CustomerListScreen} options={{ title: 'Customers' }} />
              <Stack.Screen name="CustomerDetail" component={CustomerDetailScreen} options={{ title: 'Customer' }} />
              <Stack.Screen name="SalesOrderList" component={SalesOrderListScreen} options={{ title: 'Sales Orders' }} />
              <Stack.Screen name="SalesOrderDetail" component={SalesOrderDetailScreen} options={{ title: 'Sales Order' }} />
              <Stack.Screen name="OrderTrackingList" component={OrderTrackingScreen} options={{ title: 'Order Tracking' }} />

              <Stack.Screen name="ProductionRequestList" component={ProductionRequestListScreen} options={{ title: 'Product Preparation' }} />
              <Stack.Screen name="ProductionRequestDetail" component={ProductionRequestDetailScreen} options={{ title: 'Production Request' }} />
              <Stack.Screen name="InvoiceList" component={InvoiceListScreen} options={{ title: 'Invoices' }} />
              <Stack.Screen name="InvoiceDetail" component={InvoiceDetailScreen} options={{ title: 'Invoice' }} />
              <Stack.Screen name="ReceiptList" component={ReceiptListScreen} options={{ title: 'Customer Receipts' }} />
              <Stack.Screen name="FinishedGoods" component={FinishedGoodsScreen} options={{ title: 'Finished Goods' }} />
              <Stack.Screen name="ReturnList" component={ReturnListScreen} options={{ title: 'Sales Returns' }} />
              <Stack.Screen name="ReturnDetail" component={ReturnDetailScreen} options={{ title: 'Sales Return' }} />
              <Stack.Screen name="DispatchList" component={DispatchListScreen} options={{ title: 'Dispatch' }} />
              <Stack.Screen name="DispatchDetail" component={DispatchDetailScreen} options={{ title: 'Delivery Challan' }} />
              <Stack.Screen name="DirectPacking" component={DirectPackingScreen} />

              {/* Stall */}
              <Stack.Screen name="StallDashboard" component={StallDashboardScreen} options={{ title: 'Stall Dashboard' }} />
              <Stack.Screen name="StallList" component={StallListScreen} options={{ title: 'Stalls' }} />
              <Stack.Screen name="StallDetail" component={StallDetailScreen} options={{ title: 'Stall' }} />
              <Stack.Screen name="StallReturnList" component={StallReturnListScreen} options={{ title: 'Stall Returns' }} />
              <Stack.Screen name="StallReports" component={StallReportsScreen} options={{ title: 'Stall Reports' }} />

              {/* Reports */}
              <Stack.Screen name="BusinessReport" component={BusinessReportScreen} options={{ title: 'Business Report' }} />
              <Stack.Screen name="OrderDispatchReport" component={OrderDispatchReportScreen} options={{ title: 'Orders & Dispatch' }} />
              <Stack.Screen name="StockFlowReport" component={StockFlowReportScreen} options={{ title: 'Stock Flow' }} />
              <Stack.Screen name="FactoryDashboard" component={FactoryDashboardScreen} options={{ title: 'Factory Dashboard' }} />

              {/* Users */}
              <Stack.Screen name="AccountList" component={AccountListScreen} options={{ title: 'Users' }} />
              <Stack.Screen name="AccountEdit" component={UserEditScreen} options={{ title: 'User Access' }} />
              <Stack.Screen name="AccountRole" component={RoleEditScreen} options={{ title: 'Role' }} />
              <Stack.Screen name="AsafoetidaProcess" component={AsafoetidaProcessScreen} options={{ title: 'Asafoetida Process' }} />
            </Stack.Navigator>
          </NavigationContainer>
        </View>
        {width < 900 && <MobileTabBar navRef={navRef} current={route} />}
      </View>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <PaperProvider theme={paperTheme}>
          <UiProvider>
            <Root />
          </UiProvider>
        </PaperProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}