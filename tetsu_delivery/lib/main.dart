import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import 'core/config.dart';
import 'core/private_storage.dart';
import 'features/authentication/login.dart';
import 'features/dashboard/dashboard.dart';
import 'features/notifications/driver_push.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const ProviderScope(child: TetsuDelivery()));
}

class TetsuDelivery extends StatefulWidget {
  const TetsuDelivery({super.key});

  @override
  State<TetsuDelivery> createState() => _TetsuDeliveryState();
}

class _TetsuDeliveryState extends State<TetsuDelivery> {
  late Future<void> startup = _start();

  Future<void> _start() async {
    await Supabase.initialize(
      url: AppConfig.supabaseUrl,
      publishableKey: AppConfig.supabaseKey,
      authOptions: const FlutterAuthClientOptions(
        localStorage: SecureSessionStorage(),
      ),
    );
    unawaited(DriverPush.initialize().catchError((Object _) {}));
  }

  @override
  Widget build(BuildContext context) {
    const orange = Color(0xffe75012);
    const ink = Color(0xff171411);
    return MaterialApp(
      title: 'Tetsu Delivery',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: orange).copyWith(
          primary: orange,
          onPrimary: Colors.white,
          surface: const Color(0xfffffbf7),
          onSurface: ink,
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            minimumSize: const Size(48, 48),
            backgroundColor: orange,
            foregroundColor: Colors.white,
            iconSize: 18,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            textStyle: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
          ),
        ),
        scaffoldBackgroundColor: const Color(0xfff7f6f4),
        cardTheme: CardThemeData(
          color: Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
            side: const BorderSide(color: Color(0xffe8e9eb)),
          ),
        ),
        appBarTheme: const AppBarTheme(
          backgroundColor: Colors.white,
          surfaceTintColor: Colors.transparent,
          titleTextStyle: TextStyle(
            color: ink,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        navigationBarTheme: NavigationBarThemeData(
          height: 72,
          iconTheme: WidgetStateProperty.fromMap({
            WidgetState.selected: IconThemeData(color: Color(0xffff854d)),
            WidgetState.any: IconThemeData(color: Color(0xff655e59)),
          }),
          backgroundColor: Colors.white,
          indicatorColor: Color(0xff171411),
          labelTextStyle: WidgetStatePropertyAll(
            TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
          ),
        ),
        outlinedButtonTheme: OutlinedButtonThemeData(
          style: OutlinedButton.styleFrom(
            foregroundColor: const Color(0xffaf3906),
            minimumSize: const Size(44, 38),
            padding: const EdgeInsets.symmetric(horizontal: 12),
            iconSize: 18,
            textStyle: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
            side: const BorderSide(color: Color(0xffffceb5)),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(13),
            ),
          ),
        ),
        inputDecorationTheme: const InputDecorationTheme(
          border: OutlineInputBorder(),
        ),
      ),
      home: AppConfig.invalidFields.isNotEmpty
          ? _StartupMessage(
              message:
                  'La app necesita la configuración de Tetsu Delivery. '
                  'Contacta al administrador.',
              detail: kDebugMode
                  ? 'Revisa ${AppConfig.invalidFields.join(', ')} en '
                        'dart-defines.local.json y vuelve a iniciar desde VS Code.'
                  : null,
            )
          : FutureBuilder<void>(
              future: startup,
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return _StartupMessage(
                    message: 'No pudimos recuperar la sesión.',
                    retry: () => setState(() => startup = _start()),
                  );
                }
                if (snapshot.connectionState != ConnectionState.done) {
                  return const Scaffold(
                    body: Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          BrandMark(),
                          SizedBox(height: 24),
                          CircularProgressIndicator(),
                        ],
                      ),
                    ),
                  );
                }
                final auth = Supabase.instance.client.auth;
                return StreamBuilder<AuthState>(
                  stream: auth.onAuthStateChange,
                  builder: (context, snapshot) {
                    final user = auth.currentSession?.user;
                    return user == null
                        ? const DriverLogin()
                        : DriverDashboard(
                            key: ValueKey(user.id),
                            userId: user.id,
                            email: user.email,
                          );
                  },
                );
              },
            ),
    );
  }
}

class _StartupMessage extends StatelessWidget {
  const _StartupMessage({required this.message, this.detail, this.retry});

  final String message;
  final String? detail;
  final VoidCallback? retry;

  @override
  Widget build(BuildContext context) {
    final setupDetail = detail;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const BrandMark(),
                const SizedBox(height: 24),
                Text(message, textAlign: TextAlign.center),
                if (setupDetail != null) ...[
                  const SizedBox(height: 12),
                  Text(setupDetail, textAlign: TextAlign.center),
                ],
                if (retry != null) ...[
                  const SizedBox(height: 12),
                  OutlinedButton(
                    onPressed: retry,
                    child: const Text('Reintentar'),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
